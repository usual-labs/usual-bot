/** Giving everyone a Mac beta (`Desktop/scripts/promote.mjs`), with GitHub faked and the service's database a file. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const made = []
after(() => made.forEach((path) => rmSync(path, { recursive: true, force: true })))

function place() {
  const folder = mkdtempSync(join(tmpdir(), 'usual-bot-promote-test-'))
  made.push(folder)
  const [file, log] = [join(folder, 'db'), join(folder, 'log')]
  const db = new DatabaseSync(file)
  db.exec(readFileSync(new URL('../Services/updates/schema.sql', import.meta.url), 'utf8'))
  db.exec("INSERT INTO mac VALUES ('0.24.0', 'u0', 'Old', 'a1', 1); INSERT INTO mac_betas VALUES ('0.24.1', 'u1', 'As a beta', 'b2', 2)")
  // As Wrangler: a SELECT's rows from `--command`, and nothing of them from `--file`.
  const wrangler = `#!${process.execPath}
const { DatabaseSync } = require('node:sqlite')
const db = new DatabaseSync(${JSON.stringify(file)})
const after = (name) => process.argv[process.argv.indexOf(name) + 1]
if (process.argv.includes('--command')) console.log(JSON.stringify([{ results: db.prepare(after('--command')).all() }]))
else { db.exec(require('node:fs').readFileSync(after('--file'), 'utf8')); console.log(JSON.stringify([{ results: [] }])) }
`
  writeFileSync(join(folder, 'npx'), wrangler, { mode: 0o755 })
  writeFileSync(join(folder, 'gh'), `#!/bin/sh\necho "$*" >> '${log}'\n[ -z "$GITHUB_SAYS_NO" ]\n`, { mode: 0o755 })
  const run = (version, env = {}) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [fileURLToPath(new URL('../Desktop/scripts/promote.mjs', import.meta.url)), version, "--words=It's faster", '--notes=/notes.md'], { encoding: 'utf8', env: { ...process.env, PATH: `${folder}:${process.env.PATH}`, ...env } })
    return { status, said: stdout + stderr }
  }
  const rows = (table) => db.prepare(`SELECT version, url, words FROM ${table} ORDER BY version`).all().map(({ version, url, words }) => [version, url, words].join(' '))
  return { db, run, rows, asked: () => (existsSync(log) ? readFileSync(log, 'utf8') : '') }
}

test('the beta moves to everyone’s versions and becomes the latest download, and again changes nothing', () => {
  const { run, rows, asked } = place()
  const { status, said } = run('0.24.1')
  assert.equal(status, 0, said)
  assert.deepEqual([rows('mac'), rows('mac_betas')], [['0.24.0 u0 Old', "0.24.1 u1 It's faster"], []])
  assert.match(asked(), /release edit v0\.24\.1 .*--prerelease=false --latest --notes-file \/notes\.md/)
  assert.equal(run('0.24.1').status, 0)
  assert.equal(rows('mac').length, 2)
})

test('a stopped one, an unknown one or one GitHub refuses stays as it is', () => {
  const { db, run, rows, asked } = place()
  assert.match(run('0.30.0').said, /never a beta/)
  assert.equal(run('0.24.1', { GITHUB_SAYS_NO: '1' }).status, 1)
  db.exec("INSERT INTO stops VALUES ('0.24.1', 3)")
  assert.match(run('0.24.1').said, /was stopped/)
  assert.deepEqual([rows('mac').length, rows('mac_betas').length, asked().trim().split('\n').length], [1, 1, 1])
})
