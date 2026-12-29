// `pnpm publish-update --words="…"`: every Mac with the app gets this version. It makes the version's
// GitHub release, with the packaged app in a zip and the disk image for people who don't have the app yet
// (`--image=`, from `pnpm disk-image`), and then tells our service about it (Services/updates). A version
// that's out is never replaced: a fix is a new version. `--notes=` is a file with all that's new, for
// GitHub's page. scripts/release.mjs runs this.
// `--here` is for trying an update on this Mac alone: the zip stays in a folder on it.
// Needs Wrangler and, without `--here`, `gh`, each signed in.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { release } from './app.mjs'
import { desktopDir } from './build.mjs'
import { teamOf } from './sign.mjs'

const repository = 'usual-labs/usual-bot'
const service = join(desktopDir, '..', 'Services', 'updates')
const hereFolder = '/Users/Shared/Usual Bot Updates'

const stop = (why) => {
  console.error(why)
  process.exit(1)
}
function output(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options })
  if (result.status !== 0) stop(`${command} ${args[0]} failed.\n${result.stdout}${result.stderr}`)
  return result.stdout.trim()
}
const said = (name) => process.argv.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3).trim()

const isHere = process.argv.includes('--here')
const words = said('words')
const app = resolve(process.argv.slice(2).find((argument) => !argument.startsWith('--')) ?? join(release, 'Usual Bot-darwin-arm64', 'Usual Bot.app'))
if (!words) stop('Say what’s new in it: --words="Faster chat list". People read it before they restart.')
if (!teamOf(app)) stop('This app isn’t signed with a certificate, and macOS takes an update only from the same one. Package it with USUALBOT_DESKTOP_SIGN.')
const version = output('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(app, 'Contents', 'Info.plist')])
if (version === '0.0.0') stop('This app doesn’t know its version, so it isn’t a release. Package it with its number (scripts/release-numbers.mjs).')
// What every other Mac asks before it opens it.
if (!isHere) output('xcrun', ['stapler', 'validate', app])

/** Runs SQL on the service's database, and answers with the rows. */
function database(sql) {
  const folder = mkdtempSync(join(tmpdir(), 'usual-bot-update-'))
  try {
    writeFileSync(join(folder, 'update.sql'), sql)
    const text = output('npx', ['--yes', 'wrangler@4', 'd1', 'execute', 'usual-bot-updates', '--remote', '--yes', '--json', '--file', join(folder, 'update.sql')], { cwd: service, env: { ...process.env, CI: '1' } })
    return JSON.parse(text.slice(text.indexOf('['))).flatMap(({ results }) => results ?? [])
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
const quoted = (value) => `'${String(value).replaceAll("'", "''")}'`

const work = isHere ? hereFolder : mkdtempSync(join(tmpdir(), 'usual-bot-zip-'))
mkdirSync(work, { recursive: true })
const zip = join(work, `Usual-Bot-${version}.zip`)
// `ditto` keeps the frameworks' links, which the signature covers.
output('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, zip])

let url
if (isHere) url = pathToFileURL(zip).href
else {
  const image = resolve(said('image') ?? join(release, 'Usual-Bot.dmg'))
  // The download page links to the newest release's image, so a release without one would break it.
  if (!existsSync(image)) stop(`There’s no disk image at ${image}. Make it first: pnpm disk-image.`)
  const tag = `v${version}`
  const there = spawnSync('gh', ['release', 'view', tag, '--repo', repository, '--json', 'assets', '--jq', '.assets[].name'], { encoding: 'utf8' })
  const notes = said('notes')
  // `gh` shows a new release only once its files are up. One that has them already stopped after this step.
  if (there.status !== 0) output('gh', ['release', 'create', tag, zip, image, '--repo', repository, '--verify-tag', '--title', `Usual Bot ${version}`, ...(notes ? ['--notes-file', notes] : ['--notes', words])])
  else {
    const files = [zip, image].filter((file) => !there.stdout.split('\n').includes(basename(file)))
    if (files.length > 0) output('gh', ['release', 'upload', tag, ...files, '--repo', repository])
  }
  url = `https://github.com/${repository}/releases/download/v${version}/Usual-Bot-${version}.zip`
  rmSync(work, { recursive: true, force: true })
  const found = await fetch(url, { method: 'HEAD' })
  if (!found.ok) stop(`Nobody can download it: ${url} answers ${found.status}. Is the release still a draft? Nothing was published.`)
}

const commit = output('git', ['rev-parse', '--short', 'HEAD'], { cwd: desktopDir }) + (output('git', ['status', '--porcelain', '--', '.', '../Web'], { cwd: desktopDir }) ? ' with changes' : '')
database(
  [
    // One tried on somebody's own Mac is nothing to go back to.
    ...(isHere ? [] : ["DELETE FROM mac WHERE url LIKE 'file:%';"]),
    `INSERT INTO mac (version, url, words, made_from, at) VALUES (${[version, url, words, commit].map(quoted).join(', ')}, ${Date.now()});`
  ].join('\n')
)
console.log(`Usual Bot ${version} is out${isHere ? ' for this Mac' : ''}. A Mac hears of it within the hour, or from Check for Updates in its menu. To stop it: https://bot.usual.dev/versions?app=mac`)
