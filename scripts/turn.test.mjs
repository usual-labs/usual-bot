/** `turn.sh`: one heavy build at a time on a Mac. macOS holds the lock, so there's nothing to check elsewhere. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const folder = mkdtempSync(join(tmpdir(), 'usual-bot-turn-'))
after(() => rmSync(folder, { recursive: true, force: true }))
const turn = fileURLToPath(new URL('turn.sh', import.meta.url))
const env = { PATH: process.env.PATH, HOME: folder, USUALBOT_TURN_LOCK: join(folder, 'lock') }

const run = (...command) =>
  new Promise((resolve) => {
    const child = spawn(turn, command, { env })
    let said = ''
    child.stderr.on('data', (text) => (said += text))
    child.on('close', (code) => resolve({ code, said }))
  })

test('builds go one after another, and one that waits says why', { skip: process.platform !== 'darwin' }, async () => {
  const log = join(folder, 'log')
  const build = (name) => run('sh', '-c', `echo "${name} starts" >> '${log}'; sleep 0.5; echo "${name} ends" >> '${log}'`)
  const both = await Promise.all([build('one'), build('two'), build('three')])
  assert.deepEqual(both.map(({ code }) => code), [0, 0, 0])
  const lines = readFileSync(log, 'utf8').trim().split('\n')
  assert.equal(lines.length, 6)
  for (let at = 0; at < 6; at += 2) assert.equal(lines[at + 1], lines[at].replace('starts', 'ends'))
  assert.ok(both.some(({ said }) => said.includes('Another build is running')))
})

test('a build that starts another doesn’t wait for itself, and how it ended is passed on', { skip: process.platform !== 'darwin' }, async () => {
  assert.equal((await run(turn, 'sh', '-c', 'exit 7')).code, 7)
})
