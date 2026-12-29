/**
 * What the iPhone app credits, in src/settings/licences.json: `pnpm licences` after adding, changing or
 * removing a package. `--check` only says whether the list is still right, and CI asks.
 *
 * The packages in the JavaScript come from the bundle itself. Those with native code are the ones in
 * package.json, each with what it carries inside; what they bring already compiled, without a word about
 * whose it is, has its license in licences/.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hermesClient, licencesOf, packagesIn, partInFile, partsAt } from '../../scripts/licences.mjs'

const mobile = join(import.meta.dirname, '..')
const place = join(mobile, 'src/settings/licences.json')

const built = mkdtempSync(join(tmpdir(), 'usual-bot-licences-'))
let files
try {
  execFileSync('pnpm', ['exec', 'expo', 'export', '--platform', 'ios', '--source-maps', '--no-bytecode', '--no-minify', '--output-dir', built], { cwd: mobile, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1' } })
  const maps = readdirSync(built, { recursive: true }).filter((name) => name.endsWith('.map')).map((name) => JSON.parse(readFileSync(join(built, name), 'utf8')))
  files = maps.flatMap(({ sources, sections }) => sources ?? sections.flatMap(({ map }) => map.sources))
} finally {
  rmSync(built, { recursive: true, force: true })
}
// Metro names a file from this folder: every package comes from its node_modules (metro.config.js).
const inBundle = packagesIn(files.filter((file) => file.startsWith('/node_modules/')).map((file) => join(mobile, file)))
if (inBundle.length < 20) throw new Error(`Only ${inBundle.length} packages found in the bundle: the names in its map must have changed.`)

const listed = Object.keys(JSON.parse(readFileSync(join(mobile, 'package.json'), 'utf8')).dependencies).map((name) => join(mobile, 'node_modules', name))
const ours = readdirSync(join(mobile, 'licences')).filter((name) => name.endsWith('.txt')).map((name) => partInFile(join(mobile, 'licences', name)))
const list = `${JSON.stringify(licencesOf([...partsAt(inBundle), ...partsAt(listed, { deep: true }), ...ours, hermesClient()]), null, 1)}\n`

if (!process.argv.includes('--check')) {
  writeFileSync(place, list)
  console.log(`${JSON.parse(list).parts.length} parts, in src/settings/licences.json`)
} else if (readFileSync(place, 'utf8') !== list) {
  console.error('The app’s list of licenses isn’t what’s in it any more. Run `pnpm licences` in Mobile/ and commit what changed.')
  process.exitCode = 1
}
