/**
 * Ports of ChatSnoozesTests.swift, BotRoleTests.swift and SidebarUnreadTests.swift: snoozing a
 * chat, a Bot's role under its name, and finding unread chats.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeContact, type Contact } from '@/model/contact'
import { sidebarBlocks } from '@/model/sidebar/blocks'
import { contactRole, shortRole } from '@/model/sidebar/botRole'
import { ChatSnoozes, type SnoozeStore, snoozeEnd } from '@/model/sidebar/snoozes'
import { snoozedLine } from '@/model/sidebar/snoozeWording'
import { findUnreadJump, unreadFilterShows, unreadJumpSpeech } from '@/model/sidebar/unread'
import { previewText } from '@/features/sidebar/speech'

const local = (year: number, month: number, day: number, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute).getTime()

function memory(): SnoozeStore & { kept: Map<string, unknown> } {
  const kept = new Map<string, unknown>()
  return {
    kept,
    load: (id) => (kept.get(id) as ReturnType<SnoozeStore['load']>) ?? null,
    save: (id, stored) => (stored ? kept.set(id, structuredClone(stored)) : kept.delete(id))
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('snoozing', () => {
  it('ends in an hour, tomorrow at 9 or next Monday at 9', () => {
    const friday = local(2026, 12, 11, 15, 40)
    expect(snoozeEnd('hour', friday)).toBe(friday + 3600_000)
    expect(snoozeEnd('tomorrow', friday)).toBe(local(2026, 12, 12, 9))
    expect(snoozeEnd('nextWeek', friday)).toBe(local(2026, 12, 14, 9))
    // From a Sunday, next week starts tomorrow.
    expect(snoozeEnd('nextWeek', local(2026, 12, 13, 20))).toBe(local(2026, 12, 14, 9))
  })

  it('brings a chat back at its time, at the top, and keeps it per gateway', () => {
    vi.useFakeTimers()
    const now = local(2026, 12, 13, 10)
    vi.setSystemTime(now)
    const store = memory()
    const snoozes = new ChatSnoozes(store)
    snoozes.load('gw')
    snoozes.snooze('forge', 'hour')
    expect(snoozes.snoozedUntil('forge')).toBe(now + 3600_000)
    expect(store.kept.get('gw')).toEqual({ until: { forge: now + 3600_000 }, returned: {} })

    const again = new ChatSnoozes(store)
    again.load('gw')
    expect(again.snoozedUntil('forge')).toBe(now + 3600_000)

    vi.advanceTimersByTime(3600_000 + 1000)
    expect(snoozes.snoozedUntil('forge')).toBeUndefined()
    expect(snoozes.returned.get('forge')).toBeGreaterThanOrEqual(now + 3600_000)
    snoozes.stop()
    again.stop()
  })

  it('wakes by hand, follows a renamed Bot and forgets one that’s gone', () => {
    const snoozes = new ChatSnoozes(memory())
    snoozes.now = () => 1_000
    snoozes.load('gw')
    snoozes.snoozeUntil('forge', 5_000)
    snoozes.renameAgent('forge', 'anvil')
    expect(snoozes.snoozedUntil('anvil')).toBe(5_000)
    snoozes.wake('anvil')
    expect(snoozes.snoozedUntil('anvil')).toBeUndefined()
    expect(snoozes.returned.get('anvil')).toBe(1_000)
    snoozes.forget('anvil')
    expect(snoozes.returned.size).toBe(0)
    snoozes.stop()
  })

  it('takes a snoozed chat out of the sidebar’s blocks and says until when', () => {
    const now = local(2026, 12, 13, 10)
    const contacts = [makeContact({ id: 'forge', name: 'Forge', kind: 'agent', snoozedUntil: local(2026, 12, 14, 9) }), makeContact({ id: 'scribe', name: 'Scribe', kind: 'agent' })]
    expect(sidebarBlocks(contacts, []).flatMap((block) => block.contacts.map((contact) => contact.id))).toEqual(['scribe'])
    expect(previewText(contacts[0], false, now)).toBe(snoozedLine(local(2026, 12, 14, 9), now))
    expect(snoozedLine(local(2026, 12, 14, 9), now)).toMatch(/^Snoozed until tomorrow, /)
  })

  it('sorts a chat that came back by when it came back', () => {
    const old = makeContact({ id: 'old', name: 'Old', kind: 'agent', lastActive: 1_000, returnedAt: 9_000 })
    const newer = makeContact({ id: 'newer', name: 'Newer', kind: 'agent', lastActive: 5_000 })
    expect(sidebarBlocks([newer, old], []).flatMap((block) => block.contacts.map((contact) => contact.id))).toEqual(['old', 'newer'])
  })
})

describe('a Bot’s role', () => {
  it('keeps a short description whole and cuts a long one at its first phrase', () => {
    expect(shortRole('Writes the docs')).toBe('Writes the docs')
    expect(shortRole('Research assistant, finds sources and summarises them for you')).toBe('Research assistant')
    expect(shortRole('   ')).toBeNull()
  })

  it('shows none for a room, or when the preview already says it', () => {
    const bot = makeContact({ id: 'forge', name: 'Forge', kind: 'agent', details: { profile: 'forge', description: 'Builds things' }, preview: 'Done' })
    expect(contactRole(bot)).toBe('Builds things')
    expect(contactRole({ ...bot, preview: 'Builds things' })).toBeNull()
    expect(contactRole(makeContact({ id: 'room:x', name: 'Launch', kind: 'room', details: { profile: 'x', description: 'Ship it' } }))).toBeNull()
  })
})

describe('unread chats', () => {
  const row = (id: string, unreadCount = 0, extra: Partial<Contact> = {}) => makeContact({ id, name: id, kind: 'agent', unreadCount, ...extra })

  it('keeps unread chats, those waiting on you, and the one open', () => {
    expect(unreadFilterShows(row('a', 1), null)).toBe(true)
    expect(unreadFilterShows(row('b', 0, { activity: 'needsYou' }), null)).toBe(true)
    expect(unreadFilterShows(row('c'), 'c')).toBe(true)
    expect(unreadFilterShows(row('d'), null)).toBe(false)
  })

  it('points to the nearest unread row out of sight, below first', () => {
    const rows = [row('a', 2), row('b'), row('c'), row('d', 1), row('e', 1)]
    const below = findUnreadJump(rows, new Set(['b', 'c']))
    expect(below).toEqual({ count: 3, target: 'd', isBelow: true })
    expect(unreadJumpSpeech(below!)).toBe('3 unread chats below')
    expect(findUnreadJump(rows, new Set(['d', 'e']))).toEqual({ count: 1, target: 'a', isBelow: false })
    expect(findUnreadJump(rows, new Set())).toBeNull()
  })
})
