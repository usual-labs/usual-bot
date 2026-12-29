/**
 * Publishes the screens as they are now to every phone that has the app: `pnpm publish-update`.
 * Builds them, signs what tells the app about them, and puts both on our Cloudflare Worker
 * (Services/updates). `--dry-run` stops before anything leaves this Mac, and `--words="…"` says
 * what's new instead of the last commit's own words. `--installed=<commit>` says what the TestFlight build
 * phones have was made from: the first update after it goes back to that when it's stopped.
 * `scripts/release.mjs` runs this when a release changed nothing native. Any Mac with the key can: it starts from what's live (Services/updates/live.mjs).
 *
 * A phone takes them only when its native side is the one they were made for (its runtime, a
 * fingerprint of everything native). After a change there, the app needs an install first.
 */
import { execFile, execFileSync } from 'node:child_process'
import { createHash, createSign, createVerify, randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { bringLive, filesOf, whatTheAppTrusts } from '../../Services/updates/live.mjs'
import { wayBack } from './back.mjs'

const mobile = join(dirname(fileURLToPath(import.meta.url)), '..')
const service = join(mobile, '../Services/updates')
const { origin, certificate } = whatTheAppTrusts(mobile)
const files = join(service, 'public/files')
const manifests = join(service, 'public/manifests/ios')
/** Never in the repository: whoever has it can put code on the phones. */
const keyFile = process.env.USUALBOT_UPDATES_KEY ?? join(homedir(), '.config/usual-bot/app-updates-key.pem')

const run = async (command, args, cwd = mobile) => (await promisify(execFile)(command, args, { cwd, maxBuffer: 1e8, env: { ...process.env, CI: '1' } })).stdout
const lastJSON = (text) => JSON.parse(text.trim().split('\n').at(-1))
const hash = (bytes, kind, encoding) => createHash(kind).update(bytes).digest(encoding)
const git = (...args) => execFileSync('git', args, { cwd: mobile, encoding: 'utf8' }).trim()
const said = (name) => process.argv.find((argument) => argument.startsWith(`${name}=`))?.slice(name.length + 1)

// Not the setting's own text: somebody may have put the key itself there.
if (!existsSync(keyFile)) throw new Error('The key that signs updates isn’t at ~/.config/usual-bot/app-updates-key.pem, or where USUALBOT_UPDATES_KEY says. Set that to its file.')
const key = readFileSync(keyFile, 'utf8')

const started = Date.now()
const built = mkdtempSync(join(tmpdir(), 'usual-bot-screens-'))
process.on('exit', () => rmSync(built, { recursive: true, force: true }))
const configOf = (app) => run('pnpm', ['exec', 'expo', 'config', '--json', '--type', 'public'], app).then(lastJSON)
const exportOf = (app, to) => run('pnpm', ['exec', 'expo', 'export', '--platform', 'ios', '--output-dir', to], app)
const [config, runtime, live] = await Promise.all([
  configOf(mobile),
  run('pnpm', ['exec', 'expo-updates', 'runtimeversion:resolve', '--platform', 'ios']).then((text) => lastJSON(text).runtimeVersion),
  bringLive({ origin, certificate, folder: join(service, 'public') }),
  exportOf(mobile, join(built, 'new'))
])
if (!runtime) throw new Error('Expo didn’t say which native build these screens are for.')

const contentTypes = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ttf: 'font/ttf', otf: 'font/otf', json: 'application/json' }

/** Puts a built file where the Worker serves it, named by what's in it, and says so to the app. */
function publishFile(path, ext, isCode = false) {
  const bytes = readFileSync(path)
  // `.js` makes Cloudflare compress the code: less than half of it travels.
  const name = `${hash(bytes, 'sha256', 'hex')}.${isCode ? 'js' : ext}`
  if (!existsSync(join(files, name))) writeFileSync(join(files, name), bytes)
  return {
    hash: hash(bytes, 'sha256', 'base64url'),
    // How the code asks for the file: Metro names it by its MD5.
    key: isCode ? hash(bytes, 'md5', 'hex') : basename(path),
    contentType: isCode ? 'application/javascript' : (contentTypes[ext] ?? 'application/octet-stream'),
    ...(isCode ? {} : { fileExtension: `.${ext}` }),
    url: `${origin}/files/${name}`
  }
}

/** What Expo made in `from`, published. */
function screensIn(from) {
  const { bundle, assets } = JSON.parse(readFileSync(join(from, 'metadata.json'), 'utf8')).fileMetadata.ios
  return { launchAsset: publishFile(join(from, bundle), 'hbc', true), assets: assets.map(({ path, ext }) => publishFile(join(from, path), ext)) }
}

/** One answer to what phones are offered, checked as the app would. `null` before the first version for this install. */
async function ask() {
  const answer = await fetch(`${origin}/manifest`, { headers: { 'expo-platform': 'ios', 'expo-runtime-version': runtime, 'expo-protocol-version': '1' } })
  if (answer.status === 204) return null
  if (!answer.ok) throw new Error(`${origin} didn’t say what phones have now (${answer.status}), so there’d be no way back from this version. Try again.`)
  const text = await answer.text()
  const [, sig] = /sig="([^"]+)"/.exec(answer.headers.get('expo-signature') ?? '') ?? []
  if (!sig || !createVerify('RSA-SHA256').update(text).verify(certificate, sig, 'base64')) throw new Error('What phones are offered now isn’t signed with this key.')
  return JSON.parse(text)
}

/** What's new, for the page that can stop it: the commit this is. */
function made() {
  const isChanged = git('status', '--porcelain', '--', '.', '../Web') !== ''
  return { commit: git('rev-parse', '--short', 'HEAD') + (isChanged ? ' with changes' : ''), words: said('--words') ?? git('log', '-1', '--format=%s', '--', '.', '../Web').replace(/^iPhone in React Native: /, '') }
}

// A key that isn't the certificate's in the app: every phone would turn the update down.
function signed(content) {
  const manifest = JSON.stringify(content)
  const signature = createSign('RSA-SHA256').update(manifest).sign(key, 'base64')
  if (!createVerify('RSA-SHA256').update(manifest).verify(certificate, signature, 'base64')) throw new Error('This key isn’t the one the app trusts (certs/app-updates.pem).')
  return { manifest, signature: `sig="${signature}", keyid="main", alg="rsa-v1_5-sha256"` }
}
/** For a minute or so after publishing, parts of Cloudflare still answer with the version before: the newest answer counts. */
async function offeredNow() {
  const answers = await Promise.all(Array.from({ length: 8 }, ask))
  return answers.filter((answer) => answer !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null
}

/**
 * The screens inside the TestFlight build phones have, made again from its commit. `installed` is what an app
 * without an update calls its version (`src/versionCount.ts`), and one that went back to it does again.
 */
async function asInstalled(commit) {
  const repository = join(built, 'usual-bot')
  git('worktree', 'add', '--quiet', '--detach', repository, commit)
  try {
    const app = join(repository, 'Mobile')
    for (const part of ['Web', 'Mobile']) await run('pnpm', ['install', '--frozen-lockfile'], join(repository, part))
    await run(process.execPath, ['scripts/pages.mjs', '--publishing'], app)
    const [expoClient] = await Promise.all([configOf(app), exportOf(app, join(built, 'installed'))])
    const createdAt = new Date(git('log', '-1', '--format=%cI', commit)).toISOString()
    return { id: 'installed', createdAt, runtimeVersion: runtime, ...screensIn(join(built, 'installed')), metadata: {}, extra: { expoClient, made: { commit: git('rev-parse', '--short', commit), words: 'As installed' } } }
  } finally {
    git('worktree', 'remove', '--force', repository)
  }
}

const installed = said('--installed')
const now = (await offeredNow()) ?? (installed ? await asInstalled(installed) : null)
const newest = {
  id: randomUUID(),
  createdAt: new Date().toISOString(),
  runtimeVersion: runtime,
  ...screensIn(join(built, 'new')),
  metadata: {},
  extra: { expoClient: config, made: made() }
}
if (now && !filesOf(now).every((name) => existsSync(join(files, name)))) throw new Error('What phones are offered changed while this was being built. Try again.')

const before = live.get(runtime) ?? null
const last = before && JSON.parse(before.manifest)
const past = [...(last ? [{ id: last.id, at: last.createdAt, ...(last.extra.made ?? { words: '' }) }] : []), ...(before?.past ?? [])].slice(0, 20)
writeFileSync(join(manifests, `${runtime}.json`), JSON.stringify({ ...signed(newest), ...(now && { back: signed(wayBack(now, newest)) }), past }))
const published = readdirSync(manifests).map((name) => ({ platform: 'ios', runtime: name.replace(/\.json$/, '') }))
writeFileSync(join(service, 'public/manifests/list.json'), JSON.stringify(published))

// Files no version still on offer uses, nor the one it would go back to.
const kept = readdirSync(manifests).flatMap((name) => {
  const { manifest, back } = JSON.parse(readFileSync(join(manifests, name), 'utf8'))
  return [manifest, ...(back ? [back.manifest] : [])].map((text) => JSON.parse(text))
})
const used = new Set(kept.flatMap(filesOf))
for (const name of readdirSync(files)) if (!used.has(name)) rmSync(join(files, name))

if (process.argv.includes('--dry-run')) console.log(`Built for ${runtime}, not published.`)
else {
  execFileSync('npx', ['--yes', 'wrangler@4', 'deploy'], { cwd: service, stdio: 'inherit' })
  console.log(`Published in ${Math.round((Date.now() - started) / 1000)} s. A phone gets it when the app is next opened or brought to the front.`)
}
if (!now) console.log('Stopping this version would only keep it from other phones: there’s none before it to go back to.')
if (!before && !installed) console.log('Nothing was published for this native build before. If you changed native parts, install the app again first: phones with the older build won’t get this.')
