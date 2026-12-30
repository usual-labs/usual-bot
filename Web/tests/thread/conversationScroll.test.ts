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
  it('goes there, and lets the end go', () => {
    const follower = opened()
    expect(follower.open(700)).toBe(700)
    expect(follower.chrome).toEqual({ atEnd: false, isAway: true })
    expect(follower.moved).toBe(false)
  })

  it('opens at the end when that comes first', () => {
    const follower = opened()
    expect(follower.open(1650)).toBe(1500)
    expect(follower.chrome.atEnd).toBe(true)
  })
})

interface Box {
  isConnected: boolean
  readonly offsetTop: number
  offsetHeight: number
  children: Box[]
  getBoundingClientRect(): { top: number; bottom: number; height: number }
}

/** A conversation on screen, with only what the scroller reads: rows of a height each, one above the other, of parts or not. */
function page(heights: Array<number | number[]>) {
  const rows: Box[] = []
  const above = (boxes: Box[], count: number) => boxes.slice(0, count).reduce((sum, box) => sum + box.offsetHeight, 0)
  const rect = (top: number, height: number) => ({ top, bottom: top + height, height })
  const box = (height: number | number[], place: (self: Box) => number): Box => {
    const children: Box[] = typeof height === 'number' ? [] : height.map((each) => box(each, (self) => made.offsetTop + above(children, children.indexOf(self))))
    let own = typeof height === 'number' ? height : 0
    const made: Box = {
      isConnected: true,
      children,
      get offsetTop() {
        return place(made)
      },
      get offsetHeight() {
        return children.length > 0 ? above(children, children.length) : own
      },
      set offsetHeight(value) {
        own = value
      },
      getBoundingClientRect: () => rect(made.offsetTop - scroller.scrollTop, made.offsetHeight)
    }
    return made
  }
  const add = (more: Array<number | number[]>) => rows.unshift(...more.map((height) => box(height, (self) => above(rows, rows.indexOf(self)))))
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
  let top = 0
  const scroller = {
    /** As the browser: never past the end. */
    get scrollTop() {
      return (top = Math.min(top, Math.max(above(rows, rows.length) - 500, 0)))
    },
    set scrollTop(value) {
      top = Math.max(value, 0)
    },
    clientHeight: 500,
    get scrollHeight() {
      return above(rows, rows.length)
    },
    getBoundingClientRect: () => rect(0, 500),
    addEventListener: (_: string, listener: () => void) => (scrolled = listener),
    removeEventListener() {}
  }
  add(heights)
  const scroll = new ConversationScroller()
  scroll.setScroller(scroller as unknown as HTMLElement)
  scroll.setContent({ querySelectorAll: () => rows, getBoundingClientRect: () => rect(-scroller.scrollTop, scroller.scrollHeight) } as unknown as HTMLElement)
  scroll.watch()
  return {
    scroll,
    scroller,
    rows,
    add,
    /** Where a row, or a part of one, is on screen. */
    at: (box: Box) => box.offsetTop - scroller.scrollTop,
    /** What the browser tells in a frame, in its order. */
    frame() {
      scrolled()
      resized()
    }
  }
}

describe('the line it opens at', () => {
  afterEach(() => vi.unstubAllGlobals())
  // What covers the top and the bottom comes from the page's style.
  const open = (heights: number[], line: number, underBox = 0) => {
    vi.stubGlobal('getComputedStyle', () => ({ scrollPaddingTop: '100px', scrollPaddingBottom: `${underBox}px` }))
    const chat = page(heights)
    chat.scroll.open(chat.rows[line] as unknown as HTMLElement)
    return { chat, at: chat.at(chat.rows[line]) }
  }

  it('is in the middle of what the header leaves', () => {
    expect(open([600, 600, 20, 900], 2).at).toBe(290)
  })

  it('is higher by half of what goes on under the message box', () => {
    const { chat, at } = open([600, 600, 20, 900], 2, 60)
    expect(at).toBe(260)
    expect(chat.scroll.bottomInSight).toBe(440)
  })

  it('is lower when what’s new ends before the page does', () => {
    const { chat, at } = open([600, 600, 20, 100], 2)
    expect(at).toBe(380)
    expect(chat.scroll.getChrome().atEnd).toBe(true)
  })

  it('is higher when little comes before it', () => {
    expect(open([120, 20, 900], 1).at).toBe(120)
  })
})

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

  it('leaves it there though the end of the one above it shows, and that one’s pictures are still coming', () => {
    // The button's own row is over it: the message begins 49 down.
    const chat = page([49, 300, 300, 300, 300])
    chat.scroller.scrollTop = 0
    chat.frame()
    const reading = chat.rows[1]
    const button = chat.rows[0]
    chat.scroller.scrollTop = 10
    chat.frame()
    chat.rows.splice(chat.rows.indexOf(button), 1)
    chat.add([200, [60, 160, 160, 37]])
    chat.scroll.rowsChanged()
    expect(chat.at(reading)).toBe(39)
    const [, pictures] = chat.rows
    pictures.children[1].offsetHeight = 360
    chat.frame()
    pictures.children[2].offsetHeight = 360
    chat.frame()
    expect(chat.at(reading)).toBe(39)
  })

  it('holds the part of a long reply you’ve scrolled to while its own pictures above come in', () => {
    const chat = page([[60, 160, 160, 400, 400], 300, 300])
    chat.scroller.scrollTop = 1000
    chat.frame()
    chat.scroller.scrollTop = 300
    chat.frame()
    const part = chat.rows[0].children[3]
    expect(chat.at(part)).toBe(80)
    chat.rows[0].children[1].offsetHeight = 360
    chat.frame()
    expect(chat.at(part)).toBe(80)
  })

  it('knows its own page getting shorter from you scrolling', () => {
    const chat = page([800, 300, 300])
    chat.scroller.scrollTop = 900
    chat.frame()
    chat.scroller.scrollTop = 850
    chat.frame()
    const reading = chat.rows[2]
    const before = chat.at(reading)
    // The browser cuts the scroll to the new end by itself, before the page hears of it.
    chat.rows[0].offsetHeight = 700
    chat.frame()
    expect(chat.at(reading)).toBe(before)
  })
})
