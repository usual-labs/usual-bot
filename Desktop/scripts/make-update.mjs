// `node scripts/make-update.mjs <app> <address> [folder]`: what a web server needs for the apps out
// there to update to this one: the app in a zip and `feed.json`, which Electron's autoUpdater reads
// (src/updates.ts). `address` is where the folder will be. Put the zip up first, then the feed.
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { release } from './app.mjs'
import { teamOf } from './sign.mjs'

function output(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  if (result.status !== 0) {
    console.error(result.stderr)
    process.exit(1)
  }
  return result.stdout.trim()
}

export function makeUpdate(app, address, folder) {
  if (!teamOf(app)) {
    console.error('This app isn’t signed with a certificate, and macOS takes an update only from the same one. Package it with USUALBOT_DESKTOP_SIGN.')
    process.exit(1)
  }
  const version = output('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(app, 'Contents', 'Info.plist')])
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  const zip = `Usual-Bot-Desktop-${version}.zip`
  // `ditto` keeps the frameworks' links, which the signature covers.
  output('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, join(folder, zip)])
  const url = new URL(zip, address.endsWith('/') ? address : `${address}/`).href
  const feed = { currentRelease: version, releases: [{ version, updateTo: { version, name: version, notes: '', pub_date: new Date().toISOString(), url } }] }
  writeFileSync(join(folder, 'feed.json'), JSON.stringify(feed, null, 2) + '\n')
  return { version, folder }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [app, address, folder] = process.argv.slice(2)
  if (!app || !address) {
    console.error('Use: node scripts/make-update.mjs <app> <the folder’s address> [folder]')
    process.exit(1)
  }
  const made = makeUpdate(resolve(app), address, folder ? resolve(folder) : join(release, 'update'))
  console.log(`Version ${made.version} is ready in ${made.folder}: upload the zip, then feed.json.`)
}
