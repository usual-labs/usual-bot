/** The update banner and the stale-tab notice (src/features/shell/updates.ts). */
import type { AppInfo, BuildInfo } from '@shared/api'
import { describe, expect, it } from 'vitest'
import { compareVersions, isNewerBuild, updateTitle, updateToOffer, UpdateWatch } from '@/features/shell/updates'

const build = (version: string, number: number, commit = 'abc'): BuildInfo => ({ version, build: number, commit })
const info = (current: BuildInfo, update?: AppInfo['update']): AppInfo => ({ build: current, demo: true, gateways: [], allowedGateways: [], update })

describe('compareVersions', () => {
  it('compares each part as a number', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0)
    expect(compareVersions('1.2', '1.2.0')).toBe(0)
    expect(compareVersions('1.2.0', '1.3')).toBeLessThan(0)
  })
})

describe('isNewerBuild', () => {
  const served = build('0.5.0', 202612060100, 'abc')

  it('is the same build: not stale', () => {
    expect(isNewerBuild(served, served, '0.5.0')).toBe(false)
  })

  it('sees a later build number or another commit', () => {
    expect(isNewerBuild(served, build('0.5.0', 202612070100, 'abc'), '0.5.0')).toBe(true)
    expect(isNewerBuild(served, build('0.5.0', 202612060100, 'def'), '0.5.0')).toBe(true)
  })

  it('goes by the version for local builds, which have neither', () => {
    const local = build('0.5.0', 0, 'local')
    expect(isNewerBuild(local, build('0.5.0', 0, 'local'), '0.5.0')).toBe(false)
    expect(isNewerBuild(local, build('0.6.0', 0, 'local'), '0.5.0')).toBe(true)
  })

  it('sees a page older than its server from the start', () => {
    expect(isNewerBuild(served, served, '0.4.0')).toBe(true)
  })
})

describe('updateToOffer', () => {
  it('offers a build until you said Later to it or a newer one', () => {
    const update = { version: '0.6.0', build: 5 }
    expect(updateToOffer(update, null)).toBe(update)
    expect(updateToOffer(update, 4)).toBe(update)
    expect(updateToOffer(update, 5)).toBeNull()
    expect(updateToOffer(undefined, null)).toBeNull()
    expect(updateToOffer({ version: '0.6.0', build: 0 }, null)).toBeNull()
  })

  it('words the title as the Mac does', () => {
    expect(updateTitle({ version: '0.6.0', build: 5 }, '0.5.0')).toBe('Usual Bot 0.6.0 is out.')
    expect(updateTitle({ version: '0.5.0', build: 5 }, '0.5.0')).toBe('A newer build of Usual Bot 0.5.0 is out.')
    expect(updateTitle({ version: '', build: 5 }, '0.5.0')).toBe('A new Usual Bot is out.')
  })
})

describe('UpdateWatch', () => {
  it('turns stale when the server it talks to was updated, and stays so', async () => {
    const served = build('0.5.0', 1)
    let answer = info(served)
    const watch = new UpdateWatch(info(served), '0.5.0', async () => answer)
    let changes = 0
    watch.subscribe(() => changes++)
    await watch.check()
    expect(watch.isStale).toBe(false)
    expect(changes).toBe(0)
    answer = info(build('0.5.0', 2))
    await watch.check()
    expect(watch.isStale).toBe(true)
    expect(changes).toBe(1)
    // Rolled back: this tab still came from the other build.
    answer = info(served)
    await watch.check()
    expect(watch.isStale).toBe(true)
  })

  it('offers the server’s update until Later, and keeps it when the server can’t be reached', async () => {
    const served = build('0.5.0', 1)
    let fail = false
    const watch = new UpdateWatch(info(served), '0.5.0', async () => {
      if (fail) throw new Error('offline')
      return info(served, { version: '0.6.0', build: 9 })
    })
    expect(watch.update).toBeNull()
    await watch.check()
    expect(watch.update).toEqual({ version: '0.6.0', build: 9 })
    fail = true
    await watch.check()
    expect(watch.update).toEqual({ version: '0.6.0', build: 9 })
    watch.putOff()
    expect(watch.update).toBeNull()
  })
})
