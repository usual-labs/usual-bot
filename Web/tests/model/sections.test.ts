import { describe, expect, it } from 'vitest'
import { type Contact, makeContact } from '@/model/contact'
import type { ContactPlacement } from '@/model/roster/botMetaWrite'
import { pinnedBlockId, sidebarBlocks, unassignedBlockId } from '@/model/sidebar/blocks'
import { adoptingSections, SidebarSections } from '@/model/sidebar/SidebarSections'

const work = { id: 'sec-1', name: 'Work' }

function bot(id: string, options: { section?: { id: string; name: string }; active?: number; pinned?: boolean } = {}): Contact {
  return makeContact({
    id,
    name: id,
    lastActive: (1000 - (options.active ?? 0) * 60) * 1000,
    isPinned: options.pinned ?? false,
    details: { profile: id },
    sectionId: options.section?.id,
    sectionName: options.section?.name
  })
}

const room = makeContact({ id: 'room:1', name: 'Room', kind: 'room' })

function store() {
  const saver = { saved: [] as Array<{ profile: string; placement: ContactPlacement }>, pins: [] as Array<{ profile: string; isPinned: boolean }>, failing: false }
  const sections = new SidebarSections()
  sections.saveSection = async (profile, placement) => {
    if (saver.failing) throw new Error('The gateway said no.')
    saver.saved.push({ profile, placement })
  }
  sections.savePin = async (profile, isPinned) => {
    if (saver.failing) throw new Error('The gateway said no.')
    saver.pins.push({ profile, isPinned })
  }
  return { sections, saver }
}

function pinned(sections: SidebarSections, contacts: Contact[]): string[] {
  return sections.blocks(contacts.map((contact) => sections.placed(contact))).find((block) => block.isPinned)?.contacts.map((contact) => contact.id) ?? []
}

describe('sidebar blocks', () => {
  it('is one block without sections', () => {
    const blocks = store().sections.blocks([bot('a'), bot('b')])
    expect(blocks.map((block) => block.section)).toEqual([null])
    expect(blocks[0].contacts).toHaveLength(2)
  })

  it('keeps roster order and files the rest last', () => {
    const { sections } = store()
    sections.reconcile([bot('a', { section: work })])
    const blocks = sections.blocks([
      bot('old', { section: work, active: 9 }),
      bot('new', { section: work }),
      bot('free'),
      makeContact({ id: 'lost', name: 'lost', sectionId: 'sec-lost' })
    ])
    expect(blocks.map((block) => block.id)).toEqual(['sec-1', unassignedBlockId])
    expect(blocks[0].contacts.map((contact) => contact.id)).toEqual(['new', 'old'])
    expect(blocks[1].contacts.map((contact) => contact.id)).toEqual(['free', 'lost'])
  })

  it('puts pinned chats first, out of their sections', () => {
    const { sections } = store()
    sections.reconcile([bot('a', { section: work })])
    const blocks = sections.blocks([bot('a', { section: work }), bot('kept', { section: work, pinned: true }), bot('free'), bot('loose', { active: 5, pinned: true })])
    expect(blocks.map((block) => block.id)).toEqual([pinnedBlockId, 'sec-1', unassignedBlockId])
    expect(blocks[0].contacts.map((contact) => contact.id)).toEqual(['kept', 'loose'])
  })

  it('makes pinned chats a block without sections too', () => {
    const blocks = sidebarBlocks([bot('a'), bot('b', { pinned: true })], [])
    expect(blocks.map((block) => block.contacts.map((contact) => contact.id))).toEqual([['b'], ['a']])
  })

  it('adds up what a folded block hides', () => {
    const waiting = { ...bot('a', { section: work }), activity: 'needsYou' as const }
    const unread = { ...bot('b', { section: work }), unreadCount: 3 }
    const [block] = sidebarBlocks([waiting, unread], [work])
    expect(block.needsYou).toBe(true)
    expect(block.unreadCount).toBe(3)
  })
})

describe('pins', () => {
  it('shows a pin at once and keeps it through a stale read', async () => {
    const { sections, saver } = store()
    sections.setPinned(true, bot('a'))
    expect(sections.placed(bot('a')).isPinned).toBe(true)
    await sections.writesFinished()
    expect(saver.pins).toEqual([{ profile: 'a', isPinned: true }])
    // This read started before the write landed.
    sections.reconcile([bot('a')])
    expect(sections.placed(bot('a')).isPinned).toBe(true)
    // The next one is the gateway's word.
    sections.reconcile([bot('a')])
    expect(sections.placed(bot('a')).isPinned).toBe(false)
  })

  it('puts a failed pin back and says why', async () => {
    const { sections, saver } = store()
    saver.failing = true
    sections.setPinned(false, bot('a', { pinned: true }))
    expect(sections.placed(bot('a', { pinned: true })).isPinned).toBe(false)
    await sections.writesFinished()
    expect(sections.placed(bot('a', { pinned: true })).isPinned).toBe(true)
    expect(sections.problem).not.toBeNull()
  })

  it('keeps a room’s pin off the gateway', async () => {
    const { sections, saver } = store()
    sections.setPinned(true, room)
    await sections.writesFinished()
    expect(saver.pins).toEqual([])
    expect(sections.placed(room).isPinned).toBe(true)
    expect(sections.shared.pinnedRooms).toEqual(['room:1'])
  })

  it('keeps pinned chats in place when another has newer messages', () => {
    const { sections } = store()
    sections.reconcile([bot('a', { pinned: true }), bot('b', { active: 5, pinned: true })])
    expect(pinned(sections, [bot('a', { active: 9, pinned: true }), bot('b', { pinned: true })])).toEqual(['a', 'b'])
  })

  it('puts a new pin last and leaves the others in place on an unpin', async () => {
    const { sections } = store()
    sections.reconcile([bot('a', { pinned: true }), bot('b', { active: 5, pinned: true }), bot('c', { active: 9 })])
    sections.setPinned(true, bot('c', { active: 9 }))
    sections.setPinned(false, bot('a', { pinned: true }))
    await sections.writesFinished()
    const roster = [bot('a'), bot('b', { active: 5, pinned: true }), bot('c', { active: 9, pinned: true })]
    expect(pinned(sections, roster)).toEqual(['b', 'c'])
  })

  it('moves a pinned chat to where it’s dropped', () => {
    const { sections } = store()
    const roster = [bot('a', { pinned: true }), bot('b', { active: 1, pinned: true }), bot('c', { active: 2, pinned: true })]
    sections.reconcile(roster)
    sections.movePinned('a', 'c', ['a', 'b', 'c'])
    expect(pinned(sections, roster)).toEqual(['b', 'c', 'a'])
  })

  it('keeps a renamed Bot’s pinned place and drops a forgotten one', () => {
    const { sections } = store()
    sections.reconcile([bot('a', { pinned: true }), bot('b', { active: 1, pinned: true })])
    sections.renameAgent('a', 'z')
    expect(sections.pinOrder).toEqual(['z', 'b'])
    sections.forget('b')
    expect(sections.pinOrder).toEqual(['z'])
  })
})

describe('moves and sections', () => {
  it('shows a move at once and keeps it through a stale read', async () => {
    const { sections, saver } = store()
    sections.reconcile([bot('a', { section: work }), bot('b')])
    sections.move(bot('b'), work)
    expect(sections.placed(bot('b')).sectionId).toBe(work.id)
    await sections.writesFinished()
    expect(saver.saved).toEqual([{ profile: 'b', placement: { id: work.id, name: work.name } }])
    sections.reconcile([bot('a', { section: work }), bot('b')])
    expect(sections.placed(bot('b')).sectionId).toBe(work.id)
  })

  it('puts a failed move back and says why', async () => {
    const { sections, saver } = store()
    sections.reconcile([bot('a', { section: work }), bot('b')])
    saver.failing = true
    sections.move(bot('b'), work)
    await sections.writesFinished()
    expect(sections.placed(bot('b')).sectionId).toBeUndefined()
    expect(sections.problem).not.toBeNull()
  })

  it('rebuilds a section made elsewhere from its Bots', () => {
    const { sections } = store()
    sections.reconcile([bot('a', { section: work }), makeContact({ id: 'b', name: 'b', sectionId: 'sec-nameless' })])
    expect(sections.sections).toEqual([work])
  })

  it('takes a name only when every Bot agrees', () => {
    const renamed = { id: work.id, name: 'Studio' }
    expect(adoptingSections([bot('a', { section: renamed }), bot('b', { section: renamed })], [work])).toEqual([renamed])
    expect(adoptingSections([bot('a', { section: renamed }), bot('b', { section: work })], [work])).toEqual([work])
  })

  it('renames a section on its Bots', async () => {
    const { sections, saver } = store()
    const contacts = [bot('a', { section: work }), bot('b', { section: work }), bot('c')]
    sections.reconcile(contacts)
    sections.rename(work, '  Studio ', contacts)
    sections.reconcile(contacts)
    expect(sections.sections.map((section) => section.name)).toEqual(['Studio'])
    await sections.writesFinished()
    expect(saver.saved.map((save) => save.profile)).toEqual(['a', 'b'])
    expect(saver.saved.every((save) => save.placement.name === 'Studio')).toBe(true)
  })

  it('keeps a deleted section gone while its Bots save', async () => {
    const { sections, saver } = store()
    const contacts = [bot('a', { section: work })]
    sections.reconcile(contacts)
    sections.delete(work, contacts)
    sections.reconcile(contacts)
    expect(sections.sections).toEqual([])
    await sections.writesFinished()
    expect(saver.saved[0]?.placement).toEqual({})
  })

  it('keeps a room’s section off the gateway', async () => {
    const { sections, saver } = store()
    sections.reconcile([bot('a', { section: work })])
    sections.move(room, work)
    await sections.writesFinished()
    expect(saver.saved).toEqual([])
    expect(sections.placed(room).sectionId).toBe(work.id)
    expect(sections.shared.roomSections).toEqual({ 'room:1': work.id })
  })

  it('makes a new section around its first Bot', async () => {
    const { sections } = store()
    const section = sections.create(bot('a'))
    expect(section.id.startsWith('sec-')).toBe(true)
    expect(section.name).toBe('New section')
    expect(sections.placed(bot('a')).sectionId).toBe(section.id)
    await sections.writesFinished()
  })

  it('moves sections and stops at the ends', () => {
    const { sections } = store()
    const other = { id: 'sec-2', name: 'Home' }
    sections.reconcile([bot('a', { section: work }), bot('b', { section: other })])
    sections.shift(other, -1)
    expect(sections.sections.map((section) => section.id)).toEqual(['sec-2', 'sec-1'])
    sections.shift(other, -1)
    expect(sections.sections.map((section) => section.id)).toEqual(['sec-2', 'sec-1'])
  })

  it('puts a section right before or after another', () => {
    const { sections } = store()
    sections.adoptShared({ sections: ['a', 'b', 'c'].map((id) => ({ id, name: id })) })
    const move = (id: string, side: 'before' | 'after', target: string) => {
      sections.moveSection(id, side, target)
      return sections.shared.sections?.map((section) => section.id).join('')
    }
    expect(move('c', 'before', 'a')).toBe('cab')
    expect(move('c', 'after', 'b')).toBe('abc')
    expect(move('a', 'after', 'b')).toBe('bac')
    // Nowhere to go: itself, or a section deleted meanwhile.
    expect(move('a', 'before', 'a')).toBe('bac')
    expect(move('a', 'before', 'gone')).toBe('bac')
    expect(move('gone', 'before', 'a')).toBe('bac')
  })

  it('tells the store what every browser shares, and folding only this one', () => {
    const { sections } = store()
    const shared: unknown[] = []
    const folded: string[][] = []
    sections.onSharedChange = (value) => shared.push(value)
    sections.onFoldedChange = (value) => folded.push(value)
    sections.reconcile([bot('a', { section: work })])
    sections.toggleFolded(work.id)
    expect(shared.at(-1)).toEqual({ sections: [work], roomSections: {}, pinnedRooms: [], pinOrder: [] })
    expect(folded).toEqual([[work.id]])
    expect(sections.isFolded(work.id)).toBe(true)
  })
})
