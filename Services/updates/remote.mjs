/** The service's own database, from a developer's Mac: for the scripts that publish. Wrangler has to be signed in. */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const service = dirname(fileURLToPath(import.meta.url))
/** Makes the tables that aren't there yet and leaves the others alone. */
export const schema = readFileSync(join(service, 'schema.sql'), 'utf8')
export const quoted = (value) => `'${String(value).replaceAll("'", "''")}'`

function execute(...args) {
  const { status, stdout, stderr } = spawnSync('npx', ['--yes', 'wrangler@4', 'd1', 'execute', 'usual-bot-updates', '--remote', '--yes', '--json', ...args], { cwd: service, encoding: 'utf8', env: { ...process.env, CI: '1' } })
  if (status !== 0) throw new Error(`The update service’s database didn’t take it.\n${stdout}${stderr}`)
  return stdout
}

/** Runs SQL that changes something: all of it or, when a part fails, none. */
export function change(sql) {
  const folder = mkdtempSync(join(tmpdir(), 'usual-bot-update-'))
  try {
    writeFileSync(join(folder, 'update.sql'), sql)
    execute('--file', join(folder, 'update.sql'))
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/** The rows one SELECT finds. From a file, Wrangler answers only with how many there were. */
export function rows(select) {
  const text = execute('--command', select)
  return JSON.parse(text.slice(text.indexOf('['))).flatMap(({ results }) => results ?? [])
}
