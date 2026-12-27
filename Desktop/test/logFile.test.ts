import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { fileName, LogFile, pageLines, printed, stamp, tooOld } from '../src/watch/logFile.js'

const at = new Date(2026, 11, 27, 12, 45, 1, 123).getTime()

describe('the log on disk', () => {
  it('writes lines with the local time, and those that matter at once', () => {
    const folder = mkdtempSync(join(tmpdir(), 'usual-bot-log-'))
    try {
      const log = new LogFile(folder, at)
      log.add({ at, event: 'chat.shown', fields: { ms: 120 } })
      assert.throws(() => readFileSync(log.path), 'waits for more')
      log.add({ at: at + 1, event: 'problem.error', fields: { words: 'TypeError: x is null' } })
      assert.equal(readFileSync(log.path, 'utf8'), '2026-12-27T12:45:01.123 chat.shown ms=120\n2026-12-27T12:45:01.124 problem.error words="TypeError: x is null"\n')
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  it('keeps the last 30 files, and nothing else’s', () => {
    const folder = mkdtempSync(join(tmpdir(), 'usual-bot-log-'))
    try {
      writeFileSync(join(folder, 'notes.txt'), 'mine')
      for (let day = 0; day < 40; day++) writeFileSync(join(folder, fileName(at + day * 86_400_000)), '')
      const log = new LogFile(folder, at + 50 * 86_400_000)
      log.add({ at, event: 'app.quit', fields: {} })
      const names = readdirSync(folder)
      assert.equal(names.filter((name) => name.endsWith('.log')).length, 30)
      assert.ok(names.includes('notes.txt'))
      assert.ok(!names.includes(fileName(at)), 'the oldest went')
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
    assert.deepEqual(tooOld(['a.log', 'notes.txt'], 0), [])
  })

  it('goes on without a folder it can write to', () => {
    const log = new LogFile('/dev/null/nowhere', at)
    log.add({ at, event: 'app.quit', fields: {} })
    log.flush()
  })

  it('pads its times', () => assert.equal(stamp(new Date(2026, 0, 2, 3, 4, 5, 6).getTime()), '2026-01-02T03:04:05.006'))
})

describe('lines from a page', () => {
  it('are checked, and say which window when it isn’t the main one', () => {
    const lines = pageLines([{ at: 1, event: 'chat.shown', fields: { ms: 3, words: 'ok', nested: { a: 1 }, 'bad key': 1, none: null } }, { at: 1, event: 'Not An Event', fields: {} }, { event: 'no.time' }, null], 'chat')
    assert.deepEqual(lines, [{ at: 1, event: 'chat.shown', fields: { ms: 3, words: 'ok', window: 'chat' } }])
    assert.deepEqual(pageLines('no list', null), [])
  })
})

describe('what a program printed', () => {
  it('loses its addresses', () => {
    assert.deepEqual(printed('[usual-bot-web] socket connect ECONNREFUSED 100.101.102.103:9119\n\nhttps://hermes.example.com/x failed\n'), [
      '[usual-bot-web] socket connect ECONNREFUSED <address>',
      '<address> failed'
    ])
  })
})
