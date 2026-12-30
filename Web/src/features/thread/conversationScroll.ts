/**
 * Open at the newest message and follow it until the reader scrolls away; away from it, what's at the top
 * stays where it is while what's above it comes in or grows.
 *
 * `EndFollower` decides from numbers alone; `ConversationScroller` reads them from the page.
 */
import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import { watchEdges } from '@/components/scrollEdges'

export interface Viewport {
  /** How far the content is scrolled. */
  top: number
  height: number
  content: number
}

const endOf = (view: Viewport) => Math.max(view.content - view.height, 0)
/** Within this of the end counts as at it. */
const near = 40

/** What the conversation draws: changes rarely, while the offset changes on every frame. */
export interface ScrollChrome {
  /** Following the newest message. */
  atEnd: boolean
  /** Far enough from the end for a way back to be worth covering words with. */
  isAway: boolean
}

export class EndFollower {
  follows = true
  /** You scrolled, sent or jumped since it opened: a load no longer moves it. */
  moved = false
  /** The newest messages are built: `false` after a jump far up, when the content's end isn't the conversation's. */
  endIsBuilt = true
  private last: Viewport | null = null

  /** The page scrolled, or what it holds or its size changed. Where it should be now; `null` leaves it. */
  update(view: Viewport): number | null {
    const { last } = this
    this.last = view
    const resized = last === null || last.content !== view.content || last.height !== view.height
    if (last !== null && !resized && Math.abs(view.top - last.top) > 0.5) {
      this.moved = true
      if (view.top < last.top) this.follows = false
      else if (this.endIsBuilt && view.top >= endOf(view) - near) this.follows = true
    }
    if (!this.endIsBuilt) this.follows = false
    return resized && this.follows ? this.settle(endOf(view)) : null
  }

  /** The page was put at `top` from here, so reaching it isn't a scroll of yours. */
  settle(top: number): number {
    if (this.last) this.last = { ...this.last, top }
    return top
  }

  /** Where to go for the end, followed from now on. */
  toEnd(): number {
    this.follows = true
    return this.last ? endOf(this.last) : 0
  }

  leaveEnd() {
    this.follows = false
  }

  /** Opens scrolled to `top`, unless the end comes first: then there. */
  open(top: number): number {
    if (!this.last) return 0
    const end = endOf(this.last)
    this.follows = top >= end - 0.5
    return this.settle(this.follows ? end : Math.max(top, 0))
  }

  get chrome(): ScrollChrome {
    const { last } = this
    // Less than a quarter of a page below is too little to cover the conversation's end for.
    const within = last !== null && last.top >= endOf(last) - last.height / 4
    return { atEnd: this.follows, isAway: !this.follows && !(within && this.endIsBuilt) }
  }
}

/** Rows a scroll holds on to: each message's outermost element. */
const rowSelector = ':scope > [data-row]'

export class ConversationScroller {
  readonly follower = new EndFollower()
  private scroller: HTMLElement | null = null
  private content: HTMLElement | null = null
  /**
   * What's read, and where it is in the content: the first thing that begins on screen, and the row
   * it's in, for when a new drawing of that row leaves it out. It stays the same until you scroll:
   * earlier messages can come in with the end of one just showing above it, and holding on to that
   * one instead would push you down by each of its pictures that arrives.
   */
  private anchor: { element: HTMLElement; top: number; row: HTMLElement; rowTop: number } | null = null
  /** Where the page was last put or seen: anywhere else, you scrolled. */
  private seen = 0
  /** How often you scrolled, for the log. */
  scrolls = 0
  private listeners = new Set<() => void>()
  private shown: ScrollChrome = this.follower.chrome
  /** Told after each move or change of size, to build what's needed next. */
  onMove: () => void = () => {}

  setScroller = (element: HTMLElement | null) => {
    this.scroller = element
  }
  setContent = (element: HTMLElement | null) => {
    this.content = element
  }
  get element(): HTMLElement | null {
    return this.scroller
  }
  get holds(): HTMLElement | null {
    return this.content
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  getChrome = (): ScrollChrome => this.shown

  /** Starts watching. Returns how to stop. */
  watch(): () => void {
    const { scroller, content } = this
    if (!scroller || !content) return () => undefined
    // After layout and before the page is drawn, so nothing is seen to jump. A scroll holds too: it's
    // told before the layout, so what grew above since (a picture that came) would be taken for where
    // you were, and each one would push you further from what you're reading.
    const changed = () => this.rowsChanged()
    const observer = new ResizeObserver(changed)
    observer.observe(scroller)
    observer.observe(content)
    scroller.addEventListener('scroll', changed, { passive: true })
    this.changed()
    return () => {
      observer.disconnect()
      scroller.removeEventListener('scroll', changed)
    }
  }

  /** The rows changed, or the page scrolled: keeps the end, or what's at the top, where it was. */
  rowsChanged() {
    this.changed(this.hold())
  }

  /** For the log: how far what you read has moved on screen since this was called, unless you scrolled it. */
  still(): () => number | null {
    const { scroller, anchor, scrolls } = this
    const at = () => (anchor && scroller ? anchor.element.getBoundingClientRect().top - scroller.getBoundingClientRect().top : 0)
    const before = at()
    return () => (anchor?.element.isConnected && this.scrolls === scrolls ? Math.round(at() - before) : null)
  }

  toEnd(smooth: boolean) {
    const top = this.follower.toEnd()
    this.follower.moved = true
    if (smooth && this.scroller) this.scroller.scrollTo({ top, behavior: 'smooth' })
    else this.place(top)
    this.publish()
  }

  leaveEnd() {
    this.follower.leaveEnd()
    this.publish()
  }

  /** What a floating header covers at the top, and the message box at the bottom. */
  private get covered(): { top: number; bottom: number } {
    if (!this.scroller) return { top: 0, bottom: 0 }
    const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(this.scroller)
    return { top: Number.parseFloat(scrollPaddingTop) || 0, bottom: Number.parseFloat(scrollPaddingBottom) || 0 }
  }

  /** Where the message box begins to cover the page, on screen. */
  get bottomInSight(): number {
    return this.scroller ? this.scroller.getBoundingClientRect().bottom - this.covered.bottom : 0
  }

  /** Opens with `element` in the middle of what's in sight, or at the end when that's nearer. */
  open(element: HTMLElement) {
    const view = this.read()
    if (!view) return
    this.place(this.follower.open(this.centered(element, view)))
    this.publish()
  }

  /** Puts `element` in the middle of what's in sight. */
  center(element: HTMLElement) {
    const view = this.read()
    if (!view) return
    this.follower.leaveEnd()
    this.place(this.follower.settle(Math.min(Math.max(this.centered(element, view), 0), endOf(view))))
    this.publish()
  }

  /** Where the page is scrolled to with `element` in the middle, or from its top when it's taller than the page. */
  private centered(element: HTMLElement, { height }: Viewport): number {
    const { covered } = this
    return this.topOf(element) - covered.top - Math.max((height - covered.top - covered.bottom - element.offsetHeight) / 2, 16)
  }

  /** How far the content goes on below what's shown. */
  get below(): number {
    const view = this.scroller
    return view ? view.scrollHeight - view.clientHeight - view.scrollTop : 0
  }

  private topOf(element: HTMLElement): number {
    const { scroller } = this
    return scroller ? element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop : 0
  }

  private read(): Viewport | null {
    const { scroller } = this
    if (!scroller) return null
    const view = { top: scroller.scrollTop, height: scroller.clientHeight, content: scroller.scrollHeight }
    const to = this.follower.update(view)
    if (to !== null) this.place(to)
    return view
  }

  private changed(scrolled = true) {
    if (!this.read()) return
    if (scrolled || !this.anchor || this.follower.follows) this.remember()
    this.publish()
    this.onMove()
  }

  private place(top: number) {
    const { scroller } = this
    if (!scroller) return
    this.move(top)
    this.remember()
  }

  private move(top: number) {
    const { scroller } = this
    if (!scroller) return
    if (Math.abs(scroller.scrollTop - top) > 0.5) scroller.scrollTop = top
    // The browser rounds it.
    this.seen = scroller.scrollTop
    this.follower.settle(this.seen)
  }

  /** What's above came in, went or grew: what you read stays where it was. Whether you had scrolled. */
  private hold(): boolean {
    const { scroller, anchor, seen } = this
    if (!scroller) return false
    const top = scroller.scrollTop
    // Shorter than it was, the page can end above where you were: the browser moved it then, not you.
    const cut = top < seen && top >= scroller.scrollHeight - scroller.clientHeight - 1
    const scrolled = !cut && Math.abs(top - seen) > 0.5
    this.seen = top
    if (scrolled) this.scrolls++
    if (!anchor || this.follower.follows || !anchor.row.isConnected) return true
    const rowTop = this.within(anchor.row)
    const now = anchor.element.isConnected ? this.within(anchor.element) : null
    const by = now === null ? rowTop - anchor.rowTop : now - anchor.top
    if (Math.abs(by) > 0.5) this.move((cut ? seen : top) + by)
    this.anchor = { ...anchor, rowTop, ...(now === null ? { element: anchor.row, top: rowTop } : { top: now }) }
    return scrolled
  }

  /** How far down the content it is. */
  private within(element: HTMLElement): number {
    return element.getBoundingClientRect().top - this.content!.getBoundingClientRect().top
  }

  private remember() {
    const { scroller, content } = this
    this.anchor = null
    if (!scroller || !content || this.follower.follows) return
    const rows = content.querySelectorAll<HTMLElement>(rowSelector)
    let low = 0
    let high = rows.length - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if (rows[middle].offsetTop + rows[middle].offsetHeight > scroller.scrollTop) high = middle
      else low = middle + 1
    }
    const start = scroller.getBoundingClientRect().top
    const end = start + scroller.clientHeight
    let covers: HTMLElement | null = null
    for (let index = low; index < rows.length; index++) {
      const row = rows[index]
      const { top } = row.getBoundingClientRect()
      if (index > low && top >= end) break
      const element: HTMLElement | null = top >= start - 0.5 ? row : firstBeginning(row, start, end)
      if (element) return void (this.anchor = { element, top: this.within(element), row, rowTop: this.within(row) })
      covers ??= row
    }
    if (covers) this.anchor = { element: covers, top: this.within(covers), row: covers, rowTop: this.within(covers) }
  }

  private publish() {
    const { atEnd, isAway } = this.follower.chrome
    if (atEnd === this.shown.atEnd && isAway === this.shown.isAway) return
    this.shown = { atEnd, isAway }
    for (const listener of this.listeners) listener()
  }
}

/** The first thing in `parent` that begins between `start` and `end` on screen: in a long reply, the first of its paragraphs or pictures that does. */
function firstBeginning(parent: HTMLElement, start: number, end: number): HTMLElement | null {
  for (const child of parent.children as Iterable<Element> as Iterable<HTMLElement>) {
    const { top, bottom, height } = child.getBoundingClientRect()
    if (height === 0 || bottom <= start) continue
    if (top >= start - 0.5) return top < end ? child : null
    const inside = firstBeginning(child, start, end)
    if (inside) return inside
  }
  return null
}

/** A conversation's scroller. It follows each render, before the page is drawn. */
export function useConversationScroll(): { scroll: ConversationScroller; chrome: ScrollChrome } {
  const scroll = useMemo(() => new ConversationScroller(), [])
  const chrome = useSyncExternalStore(scroll.subscribe, scroll.getChrome)
  useLayoutEffect(() => scroll.rowsChanged())
  useEffect(() => scroll.watch(), [scroll])
  useEffect(() => (scroll.element ? watchEdges(scroll.element) : undefined), [scroll])
  return { scroll, chrome }
}
