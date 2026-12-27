/**
 * Publishes the screens as they are now to every phone that has the app: `pnpm publish-update`.
 * Builds them, signs what tells the app about them, and puts both on our Cloudflare Worker
 * (Services/app-updates). `--dry-run` stops before anything leaves this Mac.
 *
 * A phone takes them only when its native side is the one they were made for (its runtime, a
 * fingerprint of everything native). After a change there, the app needs an install first.
 */
import { execFile, execFileSync } from 'node:child_process'
import { createHash, createPublicKey, createSign, createVerify, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const mobile = join(dirname(fileURLToPath(import.meta.url)), '..')
const service = join(mobile, '../Services/app-updates')
const files = join(service, 'public/files')
const manifests = join(service, 'public/manifests/ios')
/** Never in the repository: whoever has it can put code on the phones. */
const keyFile = process.env.USUALBOT_UPDATES_KEY ?? join(homedir(), '.config/usual-bot/app-updates-key.pem')

const run = async (command, args) => (await promisify(execFile)(command, args, { cwd: mobile, maxBuffer: 1e8, env: { ...process.env, CI: '1' } })).stdout
const lastJSON = (text) => JSON.parse(text.trim().split('\n').at(-1))
const hash = (bytes, kind, encoding) => createHash(kind).update(bytes).digest(encoding)

if (!existsSync(keyFile)) throw new Error(`The key that signs updates isn’t at ${keyFile}. Set USUALBOT_UPDATES_KEY to where it is.`)
const key = readFileSync(keyFile, 'utf8')

const started = Date.now()
const built = mkdtempSync(join(tmpdir(), 'usual-bot-screens-'))
process.on('exit', () => rmSync(built, { recursive: true, force: true }))
const [config, runtime] = await Promise.all([
  run('pnpm', ['exec', 'expo', 'config', '--json', '--type', 'public']).then(lastJSON),
  run('pnpm', ['exec', 'expo-updates', 'runtimeversion:resolve', '--platform', 'ios']).then((text) => lastJSON(text).runtimeVersion),
  run('pnpm', ['exec', 'expo', 'export', '--platform', 'ios', '--output-dir', built])
])
if (!runtime) throw new Error('Expo didn’t say which native build these screens are for.')

mkdirSync(files, { recursive: true })
mkdirSync(manifests, { recursive: true })
const { origin } = new URL(config.updates.url)
const contentTypes = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ttf: 'font/ttf', otf: 'font/otf', json: 'application/json' }

/** Puts a built file where the Worker serves it, named by what's in it, and says so to the app. */
function publishFile(path, ext, isCode = false) {
  const bytes = readFileSync(join(built, path))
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

const { bundle, assets } = JSON.parse(readFileSync(join(built, 'metadata.json'), 'utf8')).fileMetadata.ios
const manifest = JSON.stringify({
  id: randomUUID(),
  createdAt: new Date().toISOString(),
  runtimeVersion: runtime,
  launchAsset: publishFile(bundle, 'hbc', true),
  assets: assets.map(({ path, ext }) => publishFile(path, ext)),
  metadata: {},
  extra: { expoClient: config }
})
const signature = createSign('RSA-SHA256').update(manifest).sign(key, 'base64')
// A key that isn't the certificate's in the app: every phone would turn the update down.
const certificate = createPublicKey(readFileSync(join(mobile, config.updates.codeSigningCertificate ?? 'certs/app-updates.pem')))
if (!createVerify('RSA-SHA256').update(manifest).verify(certificate, signature, 'base64')) throw new Error('This key isn’t the one the app trusts (certs/app-updates.pem).')

const isNewRuntime = !existsSync(join(manifests, `${runtime}.json`))
writeFileSync(join(manifests, `${runtime}.json`), JSON.stringify({ manifest, signature: `sig="${signature}", keyid="main", alg="rsa-v1_5-sha256"` }))
writeFileSync(join(service, 'public/_headers'), '/files/*\n  Cache-Control: public, max-age=31536000, immutable\n')

// Files no native build's newest screens use any more.
const used = new Set(readdirSync(manifests).flatMap((name) => JSON.parse(JSON.parse(readFileSync(join(manifests, name), 'utf8')).manifest)).flatMap(({ launchAsset, assets }) => [launchAsset, ...assets].map(({ url }) => basename(url))))
for (const name of readdirSync(files)) if (!used.has(name)) rmSync(join(files, name))

if (process.argv.includes('--dry-run')) console.log(`Built for ${runtime}, not published.`)
else {
  execFileSync('npx', ['--yes', 'wrangler@4', 'deploy'], { cwd: service, stdio: 'inherit' })
  console.log(`Published in ${Math.round((Date.now() - started) / 1000)} s. A phone gets it when the app is next opened or brought to the front.`)
}
if (isNewRuntime) console.log('Nothing was published for this native build before. If you changed native parts, install the app again first: phones with the older build won’t get this.')
