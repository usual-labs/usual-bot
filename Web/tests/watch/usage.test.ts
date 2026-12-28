/** Share Anonymous Usage: nothing before you turn it on, then once a day, and never who. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { features, featureWords, UsageCounter, type UsageCount } from '@shared/usage'

const dayMs = 86_400_000
let now = 0
let kept: string | null = null
let sent: UsageCount[] = []
let isReachable = true

/** The app as it starts: what it keeps is there from the launch before. */
const launch = (version = 'one') =>
  new UsageCounter({
    app: 'iphone',
    version,
    store: { read: () => kept, write: (text) => (kept = text) },
    send: async (count) => isReachable && sent.push(structuredClone(count)) > 0,
    now: () => now
  })
const use = (counter: UsageCounter, feature: string) => counter.hear({ event: 'used', fields: { feature } })

beforeEach(() => {
  now = Date.UTC(2026, 11, 27, 10)
  kept = null
  sent = []
  isReachable = true
})

describe('Share Anonymous Usage', () => {
  it('keeps and sends nothing while it’s off', async () => {
    const counter = launch()
    use(counter, 'call')
    counter.didNotStart('two')
    await counter.seen()
    expect([kept, sent, counter.isOn]).toEqual([null, [], false])
  })

  it('counts the version once a day, and each day’s features once it’s over', async () => {
    launch().turn(true)
    await Promise.resolve()
    const counter = launch()
    for (const feature of ['call', 'dictation', 'call', 'something else']) use(counter, feature)
    await counter.seen()
    expect(sent).toEqual([{ app: 'iphone', version: 'one' }])
    now += dayMs
    await launch().seen()
    await launch().seen()
    expect(sent.slice(1)).toEqual([{ app: 'iphone', version: 'one', days: [{ day: '2026-12-27', features: ['call', 'dictation'] }] }])
  })

  it('says a day it was only opened too', async () => {
    launch().turn(true)
    await Promise.resolve()
    now += dayMs
    await launch().seen()
    expect(sent[1].days).toEqual([{ day: '2026-12-27', features: [] }])
  })

  it('counts an app left open over midnight when it’s used', async () => {
    const counter = launch()
    counter.turn(true)
    await Promise.resolve()
    now += dayMs
    use(counter, 'message')
    await Promise.resolve()
    expect(sent.map(({ version, days }) => [version, days?.length])).toEqual([['one', undefined], ['one', 1]])
    // Today's, for tomorrow.
    expect(JSON.parse(kept!).days).toEqual({ '2026-12-28': ['message'] })
  })

  it('moves over to the new version, and says when one didn’t start', async () => {
    launch('one').turn(true)
    await Promise.resolve()
    await launch('two').seen()
    const back = launch('one')
    back.didNotStart('two')
    await back.seen()
    await launch('one').seen()
    expect(sent.slice(1)).toEqual([
      { app: 'iphone', version: 'two', was: 'one' },
      { app: 'iphone', version: 'one', was: 'two', failed: 'two' }
    ])
  })

  it('tries again when nothing got through, for a week at most', async () => {
    isReachable = false
    launch().turn(true)
    for (let day = 0; day < 9; day += 1) {
      await launch().seen()
      now += dayMs
    }
    isReachable = true
    await launch().seen()
    expect(sent).toHaveLength(1)
    expect(sent[0].days?.map(({ day }) => day)).toEqual(['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'])
    expect(Object.keys(JSON.parse(kept!).days)).toEqual(['2027-01-05'])
  })

  it('forgets everything when you turn it off, even mid-send', async () => {
    const counter = launch()
    counter.turn(true)
    counter.turn(false)
    await Promise.resolve()
    await Promise.resolve()
    expect([kept, counter.isOn]).toEqual([null, false])
  })

  it('counts nothing you do in the demo', async () => {
    const counter = launch()
    counter.turn(true)
    counter.hear({ event: 'gateway.in_use', fields: { kind: 'demo' } })
    use(counter, 'call')
    counter.hear({ event: 'gateway.in_use', fields: { kind: 'real' } })
    use(counter, 'search')
    expect(JSON.parse(kept!).days).toEqual({ '2026-12-27': ['search'] })
  })

  it('has no name nothing uses, and lists each app’s own', () => {
    const root = join(import.meta.dirname, '../../..')
    const code = ['Web/src', 'Mobile/src'].flatMap((folder) => readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name)).map((name) => readFileSync(join(root, folder, name), 'utf8')))
    const used = new Set(code.flatMap((text) => [...text.matchAll(/\bused\('([a-z_]+)'\)/g)].map(([, name]) => name)))
    expect([...used].sort()).toEqual(Object.keys(features).sort())
    expect(featureWords('iphone')).not.toContain('Quick Message')
    expect(featureWords('mac')).toContain('Quick Message')
  })
})
