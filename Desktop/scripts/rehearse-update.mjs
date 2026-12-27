// `pnpm rehearse:update`: an update from start to end on this Mac. It makes a small demo app, 0.0.1,
// and the same one as 0.0.2, and serves the second as an update from a folder, to this Mac only,
// until you press ⌃C. They have a name and an ID of their own, open only the demo, and never touch
// your own copy. Needs `USUALBOT_DESKTOP_SIGN`. `--build-only` makes them and stops.
import { spawnSync } from 'node:child_process'
import { createReadStream, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, dirname, join } from 'node:path'
import { assemble, finish, release } from './app.mjs'
import { buildAll } from './build.mjs'
import { makeUpdate } from './make-update.mjs'
import { buildHelper } from './native.mjs'

const port = 8791
const address = `http://127.0.0.1:${port}/`
const name = 'Usual Bot Update Rehearsal'
const id = 'labs.usual.UsualBot.desktop.rehearsal'
const versions = ['0.0.1', '0.0.2']

if (!process.env.USUALBOT_DESKTOP_SIGN?.trim()) {
  console.error('Set USUALBOT_DESKTOP_SIGN to your certificate’s name or SHA-1 (`security find-identity -v -p codesigning` lists them). macOS doesn’t update an app that’s signed ad hoc.')
  process.exit(1)
}

function must(command, args) {
  if (spawnSync(command, args, { stdio: 'inherit' }).status !== 0) process.exit(1)
}

const folderOf = (part) => join(release, 'rehearsal', part)
rmSync(folderOf(''), { recursive: true, force: true })
if (!process.argv.includes('--no-build')) buildAll()
const older = await assemble({ name, id, version: versions[0], out: folderOf('older'), helper: buildHelper(), extensions: [] })
// The same app again, one version on.
const newer = join(folderOf('newer'), basename(older))
must('ditto', [older, newer])
for (const key of ['CFBundleShortVersionString', 'CFBundleVersion']) must('plutil', ['-replace', key, '-string', versions[1], join(newer, 'Contents', 'Info.plist')])
const versionFile = join(newer, 'Contents', 'Resources', 'app', 'web', 'version.json')
writeFileSync(versionFile, JSON.stringify({ ...JSON.parse(readFileSync(versionFile, 'utf8')), version: versions[1] }) + '\n')
for (const app of [older, newer]) finish(app, { id, feed: `${address}feed.json`, demo: true })
const { folder } = makeUpdate(newer, address, folderOf('served'))

console.log(`\nThe older app: ${older}\nIts update: ${folder}`)
if (process.argv.includes('--build-only')) process.exit(0)

const server = createServer((request, response) => {
  // Only this folder's own two files.
  const path = join(folder, basename(new URL(request.url ?? '/', address).pathname))
  const found = dirname(path) === folder && existsSync(path) && basename(path) !== basename(folder)
  console.log(`${new Date().toLocaleTimeString()} ${found ? 200 : 404} ${basename(path)}`)
  response.writeHead(found ? 200 : 404, { 'Content-Type': path.endsWith('.json') ? 'application/json' : 'application/zip' })
  if (found) createReadStream(path).pipe(response)
  else response.end()
})
server.on('error', (error) => {
  console.error(`Couldn’t serve the update on port ${port}: ${error.message}`)
  process.exit(1)
})
server.listen(port, '127.0.0.1', () => console.log(`Serving it at ${address}. Open the older app and choose Check for Updates in its menu. ⌃C stops this.`))
