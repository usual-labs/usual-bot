// `node scripts/promote.mjs 0.27.1 --notes=<file>`: every Mac gets the version that only those asking for betas had,
// and the download page goes to it. Nothing is built: it's the app people tried. scripts/release.mjs runs this, with all
// that's new since the last version everyone got in the file. Needs Wrangler and `gh`, each signed in.
import { spawnSync } from 'node:child_process'
import { change, quoted, rows } from '../../Services/updates/remote.mjs'

const repository = 'usual-labs/usual-bot'
const version = process.argv[2]
const notes = process.argv.find((argument) => argument.startsWith('--notes='))?.slice('--notes='.length)
const words = process.argv.find((argument) => argument.startsWith('--words='))?.slice('--words='.length)
const stop = (why) => {
  console.error(why)
  process.exit(1)
}
if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || !notes || !words) stop('Usage: node scripts/promote.mjs <version> --words="…" --notes=<file>')

const [found] = rows(`SELECT (SELECT count(*) FROM mac WHERE version = ${quoted(version)}) AS everyones, (SELECT count(*) FROM mac_betas WHERE version = ${quoted(version)}) AS betas, (SELECT count(*) FROM stops WHERE id = ${quoted(version)}) AS stopped`)
if (!found) stop('The update service’s database gave no answer, so nothing was published. Try again.')
if (found.stopped) stop(`${version} was stopped, so nothing was published.`)
if (!found.everyones && !found.betas) stop(`${version} was never a beta for the Mac, so nothing was published.`)

// First: a Mac may already have it, and this only moves the page. Done again, it changes nothing.
const { status, stderr } = spawnSync('gh', ['release', 'edit', `v${version}`, '--repo', repository, '--prerelease=false', '--latest', '--notes-file', notes], { encoding: 'utf8' })
if (status !== 0) stop(`GitHub didn’t make ${version} the latest release, so nothing was published.\n${stderr}`)
if (!found.everyones)
  change(
    [
      `INSERT INTO mac (version, url, words, made_from, at) SELECT version, url, ${quoted(words)}, made_from, ${Date.now()} FROM mac_betas WHERE version = ${quoted(version)};`,
      `DELETE FROM mac_betas WHERE version = ${quoted(version)};`
    ].join('\n')
  )
console.log(`Usual Bot ${version} is out for everyone. A Mac hears of it within the hour. To stop it: https://bot.usual.dev/versions?app=mac`)
