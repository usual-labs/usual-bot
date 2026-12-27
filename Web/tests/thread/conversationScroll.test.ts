/** Port of UsualUITests/ConversationScrollStateTests.swift, for the page's own following (src/features/thread/conversationScroll.ts). */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConversationScroller, EndFollower } from '@/features/thread/conversationScroll'

const view = (top: number, content = 2000, height = 500) => ({ top, content, height })

function opened(content = 2000) {
  const follower = new EndFollower()
  const top = follower.update(view(0, content))
  follower.update(view(top ?? 0, content))
  return follower
}

describe('following the end', () => {
  it('opens at the newest message and stays there as it grows', () => {
    const follower = new EndFollower()
    expect(follower.update(view(0))).toBe(1500)
    expect(follower.update(view(1500))).toBeNull()
    expect(follower.moved).toBe(false)
    expect(follower.update(view(1500, 2300))).toBe(1800)
    expect(follower.chrome).toEqual({ atEnd: true, isAway: false })
  })

  it('stops when you scroll up, and takes up again at the end', () => {
    const follower = opened()
    follower.update(view(1200))
    expect(follower.moved).toBe(true)
    expect(follower.chrome).toEqual({ atEnd: false, isAway: true })
    expect(follower.update(view(1200, 2300))).toBeNull()
    follower.update(view(1790, 2300))
    expect(follower.chrome.atEnd).toBe(true)
  })

  it('offers no way back for less than a quarter of a page', () => {
    const follower = opened()
    follower.update(view(1400))
    expect(follower.chrome).toEqual({ atEnd: false, isAway: false })
  })

  it('doesn’t take what the page did for your scroll', () => {
    const follower = opened()
    follower.settle(900)
    follower.update(view(900))
    expect(follower.moved).toBe(false)
  })

  it('never follows while the newest messages aren’t built', () => {
    const follower = opened()
    follower.endIsBuilt = false
    expect(follower.update(view(1500, 2400))).toBeNull()
    follower.update(view(1900, 2400))
    expect(follower.chrome).toEqual({ atEnd: false, isAway: true })
    follower.endIsBuilt = true
    expect(follower.toEnd()).toBe(1900)
    expect(follower.chrome.atEnd).toBe(true)
  })
})

describe('opening at the first new message', () => {
  it('shows it under the top, and lets the end go', () => {
    const follower = opened()
    expect(follower.open(700)).toBe(700)
    expect(follower.chrome).toEqual({ atEnd: false, isAway: true })
    expect(follower.moved).toBe(false)
  })

  it('opens at the end when what’s new fits on screen', () => {
    const follower = opened()
    expect(follower.open(1650)).toBe(1500)
    expect(follower.chrome.atEnd).toBe(true)
  })
})

/** A conversation on screen, with only what the scroller reads: rows of a height each, one above the other. */
function page(heights: number[]) {
  const rows: Array<{ isConnected: boolean; readonly offsetTop: number; offsetHeight: number }> = []
  const above = (count: number) => rows.slice(0, count).reduce((sum, row) => sum + row.offsetHeight, 0)
  const add = (more: number[]) => {
    rows.unshift(
      ...more.map((offsetHeight) => ({
        isConnected: true,
        get offsetTop(): number {
          return above(rows.indexOf(this))
        },
        offsetHeight
      }))
    )
  }
  add(heights)
  let resized = () => {}
  let scrolled = () => {}
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(told: () => void) {
        resized = told
      }
      observe() {}
      disconnect() {}
    }
  )
  const scroller = {
    scrollTop: 0,
    clientHeight: 500,
    get scrollHeight() {
      return above(rows.length)
    },
    addEventListener: (_: string, listener: () => void) => (scrolled = listener),
    removeEventListener() {}
  }
  const scroll = new ConversationScroller()
  scroll.setScroller(scroller as unknown as HTMLElement)
  scroll.setContent({ querySelectorAll: () => rows } as unknown as HTMLElement)
  scroll.watch()
  return {
    scroll,
    scroller,
    rows,
    add,
    /** Where a row is on screen. */
    at: (row: (typeof rows)[number]) => row.offsetTop - scroller.scrollTop,
    /** What the browser tells in a frame, in its order. */
    frame() {
      scrolled()
      resized()
    }
  }
}

describe('earlier messages coming in above', () => {
  afterEach(() => vi.unstubAllGlobals())

  function readingTheTop() {
    const chat = page([300, 300, 300, 300, 300])
    chat.scroller.scrollTop = 0
    chat.frame()
    const reading = chat.rows[0]
    chat.add([200, 200, 200])
    chat.scroll.rowsChanged()
    return { chat, reading }
  }

  it('leaves the one you’re reading where it was', () => {
    const { chat, reading } = readingTheTop()
    expect(chat.at(reading)).toBe(0)
  })

  it('and still does when a picture above arrives before the page hears of its own scroll', () => {
    const { chat, reading } = readingTheTop()
    // The browser tells of a scroll before it lays out, and what's on the page has grown by then.
    chat.rows[1].offsetHeight = 450
    chat.frame()
    expect(chat.at(reading)).toBe(0)
    chat.rows[0].offsetHeight = 380
    chat.frame()
    expect(chat.at(reading)).toBe(0)
  })

  it('goes where you scroll meanwhile', () => {
    const { chat, reading } = readingTheTop()
    chat.scroller.scrollTop -= 50
    chat.rows[0].offsetHeight = 380
    chat.frame()
    expect(chat.at(reading)).toBe(50)
  })
})
