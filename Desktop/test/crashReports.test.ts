import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { comesBack, type CrashReport, CrashReports, shareName } from '../src/watch/crashReports.js'

const day = 86_400_000
let folder = ''
let now = new Date(2026, 11, 24, 10, 41).getTime()
let keeps = true
let told = 0

const launch = () => {
  const reports = new CrashReports({
    folder: join(folder, 'Crash Reports'),
    dumps: join(folder, 'dumps'),
    about: { version: '1.2.3', electron: '45.7.0', system: 'macOS 27.3', device: 'Mac15,6' },
    lines: () => ['a line of this run\n'],
    linesBefore: () => ['the last run’s last line'],
    keeps: () => keeps,
    changed: () => told++,
    now: () => now
  })
  reports.launch()
  return reports
}
/** What Chromium leaves behind for any process that crashed. */
const dump = (at: number) => {
  const pending = join(folder, 'dumps', 'pending')
  mkdirSync(pending, { recursive: true })
  writeFileSync(join(pending, `${at}.dmp`), 'memory')
  utimesSync(join(pending, `${at}.dmp`), new Date(at), new Date(at))
}
const read = (reports: CrashReports, id: string) => JSON.parse(reports.file(id)!.data.toString()) as CrashReport

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'usual-bot-crashes-'))
  now = new Date(2026, 11, 24, 10, 41).getTime()
  keeps = true
  told = 0
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

describe('crash reports', () => {
  it('tells at the next launch that the app crashed', () => {
    launch()
    now += 60_000
    dump(now)
    now += 60_000
    const reports = launch()
    const [crash] = reports.list()
    assert.deepEqual(crash, { id: `crash-${now - 60_000}`, at: now - 60_000, what: 'app' })
    const report = read(reports, crash.id)
    assert.deepEqual(report.lines, ['the last run’s last line'])
    assert.equal(report.app.device, 'Mac15,6')
    assert.equal(reports.file(crash.id)!.name, 'Usual Bot crash report 2026-12-24 10.42.json')
  })

  it('says nothing of a run that quit, or that was only force quit', () => {
    launch().quit()
    dump(now + 1_000)
    now += 60_000
    assert.deepEqual(launch().list(), [])
    now += 60_000
    assert.deepEqual(launch().list(), [])
  })

  it('tells of a page’s crash at once, and not again at the next launch', () => {
    const reports = launch()
    now += 60_000
    dump(now + 500)
    reports.pageCrashed('crashed', 11)
    reports.pageCrashed('killed', 9)
    assert.equal(told, 1)
    assert.deepEqual(reports.list().map((crash) => crash.what), ['page'])
    now += 60_000
    assert.equal(launch().list().length, 1)
  })

  it('is offered once, one offer for all there are', () => {
    const reports = launch()
    reports.pageCrashed('crashed', 11)
    now += 60_000
    reports.pageCrashed('oom', 5)
    assert.equal(reports.offer()?.at, now)
    keeps = false
    assert.equal(reports.offer(), null)
    keeps = true
    reports.markOffered()
    assert.equal(reports.offer(), null)
    assert.equal(launch().offer(), null)
    now += 60_000
    reports.pageCrashed('crashed', 11)
    assert.equal(reports.offer()?.at, now)
  })

  it('keeps five, for thirty days, and none while it’s off', () => {
    const reports = launch()
    for (let count = 0; count < 7; count++) {
      now += 1_000
      reports.pageCrashed('crashed', 11)
    }
    assert.equal(reports.list().length, 5)
    keeps = false
    now += 1_000
    reports.pageCrashed('crashed', 11)
    assert.equal(reports.list().length, 5)
    assert.ok(reports.list().every((crash) => crash.at < now))
    dump(now)
    now += 31 * day
    launch()
    assert.deepEqual(reports.list(), [])
    assert.deepEqual(readdirSync(join(folder, 'dumps', 'pending')), [])
  })

  it('deletes them all, the dumps too', () => {
    const reports = launch()
    dump(now)
    reports.pageCrashed('crashed', 11)
    reports.deleteAll()
    assert.deepEqual(reports.list(), [])
    assert.deepEqual(readdirSync(join(folder, 'dumps', 'pending')), [])
  })

  it('names a file by the local time', () => assert.equal(shareName(new Date(2026, 0, 2, 3, 4).getTime()), 'Usual Bot crash report 2026-01-02 03.04.json'))

  it('gives only its own reports', () => assert.equal(launch().file('../run'), null))
})

describe('a page that crashed', () => {
  it('opens again, unless it keeps crashing', () => {
    assert.equal(comesBack([now], now), true)
    assert.equal(comesBack([now - 20_000, now - 10_000, now], now), false)
    assert.equal(comesBack([now - 3 * 60_000, now - 2 * 60_000, now], now), true)
  })
})
