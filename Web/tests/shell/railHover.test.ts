/** Port of RailHoverTests.swift and UnreadMarksTests.swift: the rail's card, and what a picture alone shows for its chat. */
import { describe, expect, it } from 'vitest'
import { RailHover, railCardPlace } from '@/model/sidebar/railHover'
import { unreadMarks } from '@/model/sidebar/unreadMarks'

describe('the rail’s card', () => {
  it('waits for the first chat, then shows the next at once', () => {
    const hover = new RailHover()
    expect(hover.pointer('forge', 0)).toBe(true)
    expect(hover.shown).toBeNull()
    hover.fire('forge')
    expect([hover.shown, hover.fadesIn]).toEqual(['forge', true])
    // Across the gap between two avatars.
    hover.pointer(null, 1000)
    expect(hover.shown).toBeNull()
    expect(hover.pointer('atlas', 1200)).toBe(false)
    expect([hover.shown, hover.fadesIn]).toEqual(['atlas', false])
    hover.pointer(null, 2000)
    expect(hover.pointer('forge', 2400)).toBe(true)
  })

  it('stays away from a chat after a click until the pointer goes to another', () => {
    const hover = new RailHover()
    hover.pointer('forge', 0)
    hover.fire('forge')
    hover.dismiss()
    expect(hover.isActive).toBe(false)
    expect(hover.pointer('forge', 100)).toBe(false)
    expect(hover.shown).toBeNull()
    expect(hover.pointer('atlas', 200)).toBe(true)
    // One whose wait was cut short by leaving never shows.
    hover.pointer(null, 250)
    hover.fire('atlas')
    expect(hover.shown).toBeNull()
  })

  it('sits right of the picture, and never past the window’s edge', () => {
    const window = { width: 1000, height: 600 }
    const card = { width: 200, height: 60 }
    expect(railCardPlace(card, { left: 6, top: 200, width: 56, height: 60 }, window)).toEqual({ x: 72, y: 200 })
    expect(railCardPlace(card, { left: 6, top: 0, width: 56, height: 40 }, window).y).toBe(8)
    expect(railCardPlace(card, { left: 6, top: 580, width: 56, height: 60 }, window).y).toBe(532)
  })
})

describe('what a picture alone shows', () => {
  const chat = (activity: 'idle' | 'working' | 'needsYou', unreadCount = 0, isMarkedUnread = false) => ({ activity, unreadCount, isMarkedUnread })

  it('is one mark on the rail', () => {
    const rim = (...of: Parameters<typeof chat>) => unreadMarks(chat(...of), false).rim
    expect([rim('needsYou', 3), rim('working', 3), rim('working'), rim('idle', 0, true), rim('idle')]).toEqual(['needsYou', 'count', 'working', 'markedUnread', null])
  })

  it('is the status on a tile’s rim and the count beside its name', () => {
    expect(unreadMarks(chat('needsYou', 3), true)).toEqual({ rim: 'needsYou', besideName: 'count', nameIsBold: true })
    expect(unreadMarks(chat('working', 2), true)).toEqual({ rim: 'working', besideName: 'count', nameIsBold: true })
    expect(unreadMarks(chat('idle', 0, true), true)).toEqual({ rim: null, besideName: 'dot', nameIsBold: true })
    expect(unreadMarks(chat('idle'), true)).toEqual({ rim: null, besideName: null, nameIsBold: false })
  })
})
