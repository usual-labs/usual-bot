import { describe, expect, it } from 'vitest'
import { TranscriptWindow, windowAround, windowFirst, windowJumpPad, windowNear, windowPage, windowPress } from '@/model/chat/transcriptWindow'

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => from + index)
const items = (ids: number[]) => ids.map((id) => ({ id }))
const opened = (list: { id: number }[]) => {
  const window = new TranscriptWindow()
  window.reset(list)
  return window
}

describe('the part of a conversation that’s built', () => {
  it('opens on its newest page, which new messages don’t push out', () => {
    const window = opened(items(range(0, 100)))
    expect(window.start(items(range(0, 130)))).toBe(100 - windowFirst)
    expect(window.start(items(range(0, 10)))).toBe(0)
  })

  it('adds 72 shown rows a press until the first message', () => {
    const list = items(range(0, windowFirst + windowPress + 3))
    const window = opened(list)
    expect(window.showEarlier(windowPress, list)).toBe(true)
    expect(window.start(list)).toBe(3)
    expect(window.showEarlier(windowPress, list)).toBe(true)
    expect(window.start(list)).toBe(0)
    expect(window.showEarlier(windowPress, list)).toBe(false)
  })

  it('counts only rows the view shows', () => {
    const list = items(range(0, 400))
    const window = opened(list)
    window.showEarlier(10, list, null, { shown: (index) => index % 2 === 0 })
    expect(window.start(list)).toBe(400 - windowFirst - 20)
  })

  it('reaches up to the NEW line, and never starts inside a folded exchange', () => {
    const list = items(range(0, 100))
    const window = opened(list)
    expect(window.start(list, 40)).toBe(40 - windowJumpPad)
    const exchanges = [{ start: 15, end: 30 }] as never
    expect(window.start(list, 40, { exchanges })).toBe(15)
  })

  it('starts at the next one when Undo removes the first message shown', () => {
    const window = opened(items(range(0, windowFirst + 10)))
    expect(window.start(items([...range(0, 10), 11, 12]))).toBe(10)
  })
})

describe('a jump far up', () => {
  it('builds a window around the message, not everything down to the newest', () => {
    const list = items(range(0, 900))
    const window = opened(list)
    window.go(50, list)
    expect([window.start(list), window.end(list)]).toEqual([50 - windowJumpPad, 50 + windowAround + 1])
    expect(window.hasLater(list)).toBe(true)
  })

  it('joins what’s built when it’s near, up to 24 rows and no further', () => {
    const list = items(range(0, 900))
    const newest = 900 - windowFirst
    const window = opened(list)
    window.go(newest - windowNear, list)
    expect(window.start(list)).toBe(newest - windowNear - windowJumpPad)
    expect(window.hasLater(list)).toBe(false)
    window.reset(list)
    window.go(newest - windowNear - 1, list)
    expect(window.end(list)).toBe(newest - windowNear + windowAround)
    // Below a window's end: fewer than 24 past it extends it.
    window.go(100, list)
    const end = window.end(list)
    window.go(end + windowNear - 1, list)
    expect(window.start(list)).toBe(100 - windowJumpPad)
    window.go(window.end(list) + windowNear, list)
    expect(window.start(list)).toBeGreaterThan(100)
  })

  it('reaches the newest as you scroll down, and End then puts their page back', () => {
    const list = items(range(0, 900))
    const window = opened(list)
    window.go(50, list)
    let lots = 0
    while (window.showLater(windowPage, list)) lots += 1
    expect(lots).toBeLessThanOrEqual(900 / windowPage)
    const more = items(range(0, 905))
    expect(window.end(more)).toBe(905)
    expect(window.needsNewestPage(more)).toBe(true)
    window.showNewest(more)
    expect(window.needsNewestPage(more)).toBe(false)
    expect(window.start(more, 300)).toBe(905 - windowFirst)
  })

  it('keeps its place by where a message is, as IDs don’t rise down the chat', () => {
    const list = items([...range(0, 50), 900, ...range(50, 900)])
    const window = opened(list)
    window.go(69, list)
    expect(window.start(list)).toBe(70 - windowJumpPad)
    expect(window.start(list.filter((item) => item.id !== 900))).toBe(50)
  })
})
