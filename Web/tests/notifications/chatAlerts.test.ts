/** Port of ChatAlertsTests.swift and PushSettingsAlertsTests.swift: levels, mutes and where they're kept. */
import { describe, expect, it } from 'vitest'
import { type AlertRuleStore, ChatAlertRules, pluginAlerts } from '@/model/notifications/alertRules'
import { alertsSummary, allows, isQuiet, muteEnd, parseAlertEntries } from '@/model/notifications/chatAlerts'
import { fakeHTTP } from '../model/fakes'

const local = (year: number, month: number, day: number, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute).getTime()

function memory(legacy: string[] = []): AlertRuleStore & { kept: Map<string, unknown> } {
  const kept = new Map<string, unknown>()
  let old = legacy
  return {
    kept,
    load: (id) => (kept.get(id) as ReturnType<AlertRuleStore['load']>) ?? null,
    save: (id, stored) => (stored ? kept.set(id, structuredClone(stored)) : kept.delete(id)),
    takeLegacyMutes: () => {
      const taken = old
      old = []
      return taken
    }
  }
}

describe('a chat’s notification rules', () => {
  it('lets through what its level allows, and nothing while muted', () => {
    const now = 1_000_000
    expect(allows({ level: 'all', muted: false }, false, now)).toBe(true)
    expect(allows({ level: 'needs_you', muted: false }, false, now)).toBe(false)
    expect(allows({ level: 'needs_you', muted: false }, true, now)).toBe(true)
    expect(allows({ level: 'none', muted: false }, true, now)).toBe(false)
    expect(allows({ level: 'all', muted: true, until: now + 1 }, true, now)).toBe(false)
    // A mute that ended is no mute.
    expect(allows({ level: 'all', muted: true, until: now - 1 }, true, now)).toBe(true)
    expect(isQuiet({ level: 'needs_you', muted: false }, now)).toBe(true)
  })

  it('mutes until 8 tomorrow morning, or this morning while it’s still night', () => {
    expect(muteEnd('tomorrowMorning', local(2026, 12, 13, 22))).toBe(local(2026, 12, 14, 8))
    expect(muteEnd('tomorrowMorning', local(2026, 12, 13, 3))).toBe(local(2026, 12, 13, 8))
    expect(muteEnd('untilTurnedOn', 0)).toBeUndefined()
  })

  it('says what holds now', () => {
    const now = local(2026, 12, 13, 10)
    expect(alertsSummary({ level: 'all', muted: true }, now)).toBe('Muted until you turn it back on')
    expect(alertsSummary({ level: 'all', muted: true, until: now + 30 * 60_000 }, now)).toBe('Muted for 30 more minutes')
    expect(alertsSummary({ level: 'all', muted: true, until: local(2026, 12, 14, 8) }, now)).toMatch(/^Muted until tomorrow, /)
    expect(alertsSummary({ level: 'needs_you', muted: false }, now)).toBe('Notifies only when it needs you')
    expect(alertsSummary({ level: 'none', muted: false }, now)).toBe('Notifications off')
    expect(alertsSummary({ level: 'all', muted: false }, now)).toBeNull()
  })

  it('reads the plugin’s list, a level it doesn’t know as All', () => {
    const entries = parseAlertEntries([{ chat: 'forge', level: 'needs_you', muted: true, until: 2000 }, { chat: 'room:x', level: 'someday' }, { level: 'none' }])
    expect(entries?.get('forge')).toEqual({ level: 'needs_you', muted: true, until: 2_000_000 })
    expect(entries?.get('room:x')).toEqual({ level: 'all', muted: false })
    expect(entries?.size).toBe(2)
    expect(parseAlertEntries(undefined)).toBeNull()
    expect(pluginAlerts({ phase: 'notInstalled', settings: null })).toBeNull()
    expect(pluginAlerts({ phase: 'loading', settings: null })).toBeUndefined()
  })
})

describe('where the rules are kept', () => {
  it('saves them on a gateway whose plugin keeps them', async () => {
    const http = fakeHTTP({ 'PUT /api/plugins/usual-bot/alerts/forge': (body) => body })
    const rules = new ChatAlertRules(() => http, () => '/api/plugins/usual-bot', memory())
    rules.load('gw')
    await expect(rules.setLevel('forge', 'none')).rejects.toThrow('Connect to your gateway')
    rules.heard(new Map())
    expect(rules.onGateway).toBe(true)
    await rules.mute('forge', 'untilTurnedOn')
    expect(http.calls).toEqual(['PUT /api/plugins/usual-bot/alerts/forge'])
    expect(rules.isQuiet('forge')).toBe(true)
    // Nothing for an older plugin's mute list: the gateway skips those pushes itself.
    expect(rules.silenced()).toEqual([])
  })

  it('keeps them in this browser with an older plugin, and tells it the chats silenced outright', async () => {
    const store = memory()
    const rules = new ChatAlertRules(() => null, () => '', store)
    rules.load('gw')
    rules.heard(null)
    await rules.setLevel('forge', 'none')
    await rules.setLevel('scribe', 'needs_you')
    expect(rules.silenced()).toEqual(['forge'])
    expect(rules.hereOnly({ phase: 'ready' })).toMatch(/^This applies to this browser only/)
    const again = new ChatAlertRules(() => null, () => '', store)
    again.load('gw')
    expect(again.alerts('scribe').level).toBe('needs_you')
    rules.stop()
    again.stop()
  })

  it('takes in the old per-browser mute list, and moves it to a gateway that keeps rules', async () => {
    const http = fakeHTTP({ 'PUT /api/plugins/usual-bot/alerts/forge': (body) => body })
    const rules = new ChatAlertRules(() => http, () => '/api/plugins/usual-bot', memory(['forge']))
    rules.load('gw')
    expect(rules.alerts('forge')).toEqual({ level: 'all', muted: true })
    rules.heard(new Map())
    await Promise.resolve()
    expect(http.calls).toEqual(['PUT /api/plugins/usual-bot/alerts/forge'])
    rules.stop()
  })
})
