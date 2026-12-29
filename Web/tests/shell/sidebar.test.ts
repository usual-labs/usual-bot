/** The sidebar's pure parts: chat order, widths, tiles, speech and drops (src/features/sidebar). */
import { describe, expect, it } from 'vitest'
import { matchingActions, paletteChats } from '@/features/sidebar/CommandPalette'
import { contactMatches, numberedChats, sidebarOrder, stepChat } from '@/features/sidebar/chatOrder'
import { drop, dropTarget, sectionTarget } from '@/features/sidebar/dropRules'
import { fitTiles } from '@/features/sidebar/PinnedTiles'
import { previewText, rowSpeech, sectionSpeech, stamp } from '@/features/sidebar/speech'
import { dragged, fits, isRail, railWidth, settledWidth, shownWidth, toggledWidth, wantedWidth } from '@/features/sidebar/sidebarWidth'
import { type Contact, makeContact } from '@/model/contact'
import { sidebarBlocks } from '@/model/sidebar/blocks'
import { SidebarSections } from '@/model/sidebar/SidebarSections'

const work = { id: 'sec-work', name: 'Work' }
const bot = (id: string, fields: Partial<Contact> = {}) => makeContact({ id, name: id[0].toUpperCase() + id.slice(1), details: { profile: id }, ...fields })

describe('chat order', () => {
  const blocks = sidebarBlocks([bot('atlas', { isPinned: true }), bot('forge', { sectionId: work.id, lastActive: 2 }), bot('ops', { lastActive: 3 }), bot('tutor', { lastActive: 1 })], [work])

  it('follows the sidebar, without folded sections, except in the rail', () => {
    const ids = (folded: string[], rail = false) => sidebarOrder(blocks, (id) => folded.includes(id), rail).map((contact) => contact.id)
    expect(ids([])).toEqual(['atlas', 'forge', 'ops', 'tutor'])
    expect(ids([work.id])).toEqual(['atlas', 'ops', 'tutor'])
    expect(ids([work.id], true)).toEqual(['atlas', 'forge', 'ops', 'tutor'])
  })

  it('steps around, starting at an end with none open', () => {
    const ids = ['a', 'b', 'c']
    expect(stepChat('a', 1, ids)).toBe('b')
    expect(stepChat('c', 1, ids)).toBe('a')
    expect(stepChat('a', -1, ids)).toBe('c')
    expect(stepChat(null, 1, ids)).toBe('a')
    expect(stepChat('gone', -1, ids)).toBe('c')
    expect(stepChat(null, 1, [])).toBeNull()
  })

  it('numbers the first nine', () => {
    const numbers = numberedChats(Array.from({ length: 12 }, (_, index) => `c${index}`))
    expect(numbers.get('c0')).toBe(1)
    expect(numbers.get('c8')).toBe(9)
    expect(numbers.has('c9')).toBe(false)
  })

  it('finds chats by name or last message', () => {
    expect(contactMatches({ name: 'Forge', preview: 'Needs your OK' }, 'forg')).toBe(true)
    expect(contactMatches({ name: 'Forge', preview: 'Needs your OK' }, 'needs')).toBe(true)
    expect(contactMatches({ name: 'Forge' }, 'ops')).toBe(false)
    expect(contactMatches({ name: 'Forge' }, '  ')).toBe(true)
  })

  it('lists the palette’s chats newest first, and its actions by title', () => {
    const chats = paletteChats([bot('a', { lastActive: 1 }), bot('b', { lastActive: 3 }), bot('c')], '')
    expect(chats.map((contact) => contact.id)).toEqual(['b', 'a', 'c'])
    expect(matchingActions([{ title: 'New Bot' }, { title: 'Settings' }], 'bot')).toEqual([{ title: 'New Bot' }])
  })
})

describe('sidebar width', () => {
  it('keeps the rail below a list’s width and the widest list above', () => {
    expect(wantedWidth(150, null)).toBe(railWidth)
    expect(wantedWidth(500, null)).toBe(380)
    expect(wantedWidth(300, 120)).toBe(120)
    expect(isRail(railWidth)).toBe(true)
    expect(isRail(220)).toBe(false)
  })

  it('folds to the rail when the chat would get less than its least', () => {
    expect(fits(1000, 280, 0)).toBe(true)
    expect(fits(600, 280, 0)).toBe(false)
    expect(shownWidth(280, null, 600, 0)).toBe(railWidth)
    expect(shownWidth(280, null, 1100, 390)).toBe(280)
    expect(shownWidth(280, null, 900, 390)).toBe(railWidth)
    // While you drag, it follows you.
    expect(shownWidth(280, 300, 600, 0)).toBe(300)
  })

  it('keeps the header’s buttons clear of Usual Bot’s traffic lights', () => {
    // At 100% the lights take 90 px and any list clears them; at 67% they take 135.
    expect(shownWidth(220, null, 1200, 0, 90)).toBe(238)
    expect(shownWidth(280, null, 1200, 0, 90)).toBe(280)
    expect(shownWidth(280, null, 1200, 0, 135)).toBe(283)
    // Never past the widest list, never on the rail, and not while you drag.
    expect(shownWidth(280, null, 1200, 0, 400)).toBe(380)
    expect(shownWidth(100, null, 1200, 0, 135)).toBe(railWidth)
    expect(shownWidth(280, 250, 1200, 0, 135)).toBe(250)
  })

  it('settles a drag on the rail or a list', () => {
    expect(dragged(280, -500)).toBe(railWidth)
    expect(dragged(280, 500)).toBe(380)
    expect(settledWidth(250, 280)).toBe(250)
    expect(settledWidth(200, 280)).toBe(railWidth)
    expect(settledWidth(130, railWidth)).toBe(280)
    expect(settledWidth(100, railWidth)).toBe(railWidth)
    expect(toggledWidth(true)).toBe(280)
    expect(toggledWidth(false)).toBe(railWidth)
  })
})

describe('pinned tiles', () => {
  it('fits as many as the width takes, each no wider than the most', () => {
    expect(fitTiles(2, 260, 76, 94, 4)).toEqual({ perRow: 2, tileWidth: 94 })
    expect(fitTiles(5, 260, 76, 94, 4).perRow).toBe(3)
    expect(fitTiles(5, 60, 76, 94, 4)).toEqual({ perRow: 1, tileWidth: 60 })
  })
})

describe('speech', () => {
  it('says each fact of a row in words', () => {
    const forge = bot('forge', { isPinned: true, activity: 'needsYou', unreadCount: 2 })
    expect(rowSpeech(forge, 'Needs your OK', '10:44 AM')).toBe('Forge, pinned, needs you, 2 unread, Needs your OK, 10:44 AM')
    expect(rowSpeech(bot('ops', { isMarkedUnread: true }), '', null)).toBe('Ops, unread')
    expect(previewText(bot('ops', { activity: 'working' }))).toBe('Working…')
  })

  it('says what a folded section hides', () => {
    const [block] = sidebarBlocks([bot('forge', { sectionId: work.id, activity: 'needsYou', unreadCount: 1 })], [work])
    expect(sectionSpeech(block, false)).toBe('Open')
    expect(sectionSpeech(block, true)).toBe('Folded, needs you, 1 unread')
  })

  it('stamps today with the time, then Yesterday, the weekday and the date', () => {
    const now = new Date(2026, 11, 6, 15, 0).getTime()
    expect(stamp(new Date(2026, 11, 6, 9, 5).getTime(), now, 'en-US')).toMatch(/9:05/)
    expect(stamp(new Date(2026, 11, 5, 23, 0).getTime(), now, 'en-US')).toBe('Yesterday')
    expect(stamp(new Date(2026, 11, 2).getTime(), now, 'en-US')).toBe('Wednesday')
    expect(stamp(new Date(2026, 10, 20).getTime(), now, 'en-US')).toBe('Nov 20')
  })
})

describe('drops', () => {
  const contacts = [bot('atlas', { isPinned: true }), bot('scribe', { isPinned: true }), bot('forge', { sectionId: work.id }), bot('ops')]
  const grouped = sidebarBlocks(contacts, [work], ['atlas', 'scribe'])

  it('says where a chat would go', () => {
    const forge = contacts[2]
    expect(dropTarget(forge, { kind: 'pin', id: 'atlas' }, grouped, true)).toEqual({ kind: 'pin', id: 'atlas' })
    expect(dropTarget(contacts[0], { kind: 'pin', id: 'atlas' }, grouped, true)).toBeNull()
    expect(dropTarget(forge, { kind: 'block', id: 'pinned' }, grouped, true)).toEqual({ kind: 'block', id: 'pinned' })
    expect(dropTarget(contacts[0], { kind: 'block', id: 'pinned' }, grouped, true)).toBeNull()
    expect(dropTarget(forge, { kind: 'block', id: 'unassigned' }, grouped, true)).toEqual({ kind: 'block', id: 'unassigned' })
    // With no sections an unpinned chat has nowhere else to go.
    const flat = sidebarBlocks(contacts, [], ['atlas', 'scribe'])
    expect(dropTarget(contacts[3], { kind: 'block', id: 'unassigned' }, flat, false)).toBeNull()
    expect(dropTarget(contacts[0], { kind: 'block', id: 'unassigned' }, flat, false)).toEqual({ kind: 'block', id: 'unassigned' })
    expect(dropTarget(forge, null, grouped, true)).toBeNull()
  })

  it('says where a section would go, and nothing where it already is', () => {
    const shown = ['a', 'b', 'c']
    expect(sectionTarget('c', { kind: 'before', id: 'a' }, shown)).toEqual({ kind: 'before', id: 'a' })
    expect(sectionTarget('a', { kind: 'after', id: 'c' }, shown)).toEqual({ kind: 'after', id: 'c' })
    expect(sectionTarget('b', { kind: 'before', id: 'b' }, shown)).toBeNull()
    expect(sectionTarget('b', { kind: 'before', id: 'c' }, shown)).toBeNull()
    expect(sectionTarget('c', { kind: 'after', id: 'c' }, shown)).toBeNull()
    expect(sectionTarget('a', { kind: 'block', id: 'b' }, shown)).toBeNull()
    expect(sectionTarget('a', null, shown)).toBeNull()
  })

  it('pins, moves and files as it said', () => {
    const calls: string[] = []
    const sections = {
      setPinned: (isPinned: boolean, contact: Contact, target?: string) => calls.push(`pin ${contact.id} ${isPinned} ${target ?? ''}`.trim()),
      movePinned: (id: string, target: string) => calls.push(`move ${id} ${target}`),
      move: (contact: Contact, section: { id: string } | null) => calls.push(`file ${contact.id} ${section?.id ?? 'none'}`)
    } as unknown as SidebarSections
    drop(sections, contacts[2], { kind: 'pin', id: 'scribe' }, grouped, true)
    drop(sections, contacts[0], { kind: 'pin', id: 'scribe' }, grouped, true)
    drop(sections, contacts[3], { kind: 'block', id: 'pinned' }, grouped, true)
    drop(sections, contacts[0], { kind: 'block', id: work.id }, grouped, true)
    expect(calls).toEqual(['pin forge true scribe', 'move atlas scribe', 'pin ops true', 'pin atlas false', `file atlas ${work.id}`])
  })
})
