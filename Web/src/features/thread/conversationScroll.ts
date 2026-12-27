/**
 * Port of the parts of UsualUI/Thread/ConversationViewport.swift (`ConversationScrollState`) and
 * RowAnchor a page needs: open at the newest message and follow it until the reader scrolls away;
 * away from it, the row at the top stays where it is while others above it come in or grow.
 *
 * `EndFollower` decides from numbers alone; `ConversationScroller` reads them from the page.
 */
import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from 'react'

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

  /** Opens at a row `top` down the content, unless what follows it fits on screen: then at the end. */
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
  /** The row at the top of what's shown, and where it is in the content. */
  private anchor: { row: HTMLElement; top: number } | null = null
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

  /** The rows changed, or the page scrolled: keeps the end, or the row at the top, where it was. */
  rowsChanged() {
    this.hold()
    this.changed()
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

  /** Opens at `element`, `margin` under the top. */
  open(element: HTMLElement, margin: number) {
    this.read()
    this.place(this.follower.open(this.topOf(element) - margin))
    this.publish()
  }

  /** Puts `element` in the middle. */
  center(element: HTMLElement) {
    const view = this.read()
    if (!view) return
    this.follower.leaveEnd()
    this.place(this.follower.settle(Math.min(Math.max(this.topOf(element) - Math.max((view.height - element.offsetHeight) / 2, 16), 0), endOf(view))))
    this.publish()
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

  private changed() {
    if (!this.read()) return
    this.remember()
    this.publish()
    this.onMove()
  }

  private place(top: number) {
    const { scroller } = this
    if (!scroller) return
    if (Math.abs(scroller.scrollTop - top) > 0.5) scroller.scrollTop = top
    // The browser rounds it.
    this.follower.settle(scroller.scrollTop)
    this.remember()
  }

  /** Rows above the one at the top came in, went or grew: it stays where it was. */
  private hold() {
    const { scroller, anchor } = this
    if (!scroller || !anchor || this.follower.follows || !anchor.row.isConnected) return
    const by = anchor.row.offsetTop - anchor.top
    if (Math.abs(by) > 0.5) {
      scroller.scrollTop += by
      this.follower.settle(scroller.scrollTop)
      anchor.top = anchor.row.offsetTop
    }
  }

  private remember() {
    const { scroller, content } = this
    if (!scroller || !content || this.follower.follows) {
      this.anchor = null
      return
    }
    const rows = content.querySelectorAll<HTMLElement>(rowSelector)
    let low = 0
    let high = rows.length - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if (rows[middle].offsetTop + rows[middle].offsetHeight > scroller.scrollTop) high = middle
      else low = middle + 1
    }
    const row = rows[low]
    this.anchor = row ? { row, top: row.offsetTop } : null
  }

  private publish() {
    const { atEnd, isAway } = this.follower.chrome
    if (atEnd === this.shown.atEnd && isAway === this.shown.isAway) return
    this.shown = { atEnd, isAway }
    for (const listener of this.listeners) listener()
  }
}

/** A conversation's scroller. It follows each render, before the page is drawn. */
export function useConversationScroll(): { scroll: ConversationScroller; chrome: ScrollChrome } {
  const scroll = useMemo(() => new ConversationScroller(), [])
  const chrome = useSyncExternalStore(scroll.subscribe, scroll.getChrome)
  useLayoutEffect(() => scroll.rowsChanged())
  useEffect(() => scroll.watch(), [scroll])
  return { scroll, chrome }
}
