/**
 * How the chats behave on screen, for the trials' log: how long one takes to show, whether its
 * messages move by themselves, and how smooth a scroll was. It looks at the page from outside, so
 * nothing in the chat's own code knows about it.
 */
import { parseRoute, routeContactId } from '@/features/shell/routes'
import { isOwnWindow } from '@/lib/ownWindow'
import type { AppModel } from '@/model/AppModel'
import { watch } from '@/model/watch/watch'

/** A frame counts as late once it took half as long again as the screen's usual one. */
export function scrollFrames(times: readonly number[]): { frames: number; latePercent: number; worstMs: number } {
  const gaps = times.slice(1).map((time, index) => time - times[index]!)
  if (gaps.length === 0) return { frames: 0, latePercent: 0, worstMs: 0 }
  // The usual frame is a quick one, not the middle one: a scroll that's late throughout has no good middle. 120 Hz is 8.3 ms.
  const usual = Math.min(1000 / 60, Math.max(1000 / 120, [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 4)]!))
  const late = gaps.filter((gap) => gap > usual * 1.5).length
  return { frames: gaps.length, latePercent: Math.round((late / gaps.length) * 1000) / 10, worstMs: Math.round(Math.max(...gaps)) }
}

/** Whether the messages moved by themselves: more than a few pixels, and not only to follow the newest one. */
export function jumped(before: { offset: number; atEnd: boolean }, now: { offset: number; atEnd: boolean }): number | null {
  const moved = Math.round(now.offset - before.offset)
  if (Math.abs(moved) <= 4 || (before.atEnd && now.atEnd)) return null
  return moved
}

/** Yours still counts for this long: a wheel's glide goes on, and a click may scroll smoothly. */
const yoursMs = 1_000
const stillMs = 200

class ListWatch {
  private place: { row: Element; offset: number; atEnd: boolean } | null = null
  private frames: number[] = []
  private from = 0
  private lastScroll = 0
  private pending = false
  private readonly sizes: ResizeObserver

  constructor(
    readonly list: HTMLElement,
    private readonly yours: () => number
  ) {
    this.sizes = new ResizeObserver(() => this.look('size'))
    if (list.firstElementChild) this.sizes.observe(list.firstElementChild)
    this.keep()
  }

  stop() {
    this.sizes.disconnect()
  }

  private get atEnd() {
    return this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 40
  }

  /** The first message on screen, and where it is. */
  private keep() {
    const top = this.list.getBoundingClientRect().top
    for (const row of this.list.querySelectorAll('[data-row-id]')) {
      const box = row.getBoundingClientRect()
      if (box.bottom <= top + 1) continue
      this.place = { row, offset: box.top - top, atEnd: this.atEnd }
      return
    }
    this.place = null
  }

  private get isYours() {
    const now = performance.now()
    return this.frames.length > 0 || now - this.yours() < yoursMs
  }

  /** After the page has settled where things go: a message list puts your place back in the same frame. */
  private look(why: string) {
    if (this.pending) return
    this.pending = true
    requestAnimationFrame(() => {
      this.pending = false
      const { place } = this
      if (place && place.row.isConnected && !this.isYours) {
        const offset = place.row.getBoundingClientRect().top - this.list.getBoundingClientRect().top
        const by = jumped(place, { offset, atEnd: this.atEnd })
        if (by !== null) watch('chat.jumped', { px: by, why, at_end: place.atEnd })
      }
      this.keep()
    })
  }

  scrolled() {
    const now = performance.now()
    this.lastScroll = now
    if (!this.isYours) return this.look('scroll')
    if (this.frames.length > 0) return
    this.from = this.list.scrollTop
    this.frames = [now]
    const tick = (time: number) => {
      if (performance.now() - this.lastScroll <= stillMs) {
        this.frames.push(time)
        requestAnimationFrame(tick)
        return
      }
      // Its last frames only waited to see whether it was over.
      const times = this.frames.filter((frame) => frame <= this.lastScroll + 20)
      const { frames, latePercent, worstMs } = scrollFrames(times.slice(1))
      const px = Math.round(this.list.scrollTop - this.from)
      if (frames >= 10) watch('scroll.done', { late_percent: latePercent, frames, ms: Math.round(this.lastScroll - times[0]!), worst_ms: worstMs, px })
      this.frames = []
      this.keep()
    }
    requestAnimationFrame(tick)
  }
}

/** Watches the chats of the window until the returned function is called. */
export function watchChats(app: AppModel): () => void {
  let yours = 0
  let list: ListWatch | null = null
  let openChat = routeContactId(parseRoute(location.pathname))
  let opening = 0

  const input = (event: Event) => (yours = Math.max(yours, event.timeStamp))
  const inputs = ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchmove'] as const
  const follow = (scroller: HTMLElement) => {
    if (list?.list === scroller) return
    list?.stop()
    list = new ListWatch(scroller, () => yours)
  }
  const scrolled = (event: Event) => {
    const target = event.target
    if (!(target instanceof HTMLElement) || target.getAttribute('role') !== 'log') return
    follow(target)
    list?.scrolled()
  }

  /** From the click to the chat's messages drawn. */
  const show = (id: string, from: number) => {
    const turn = ++opening
    const gateway = app.active
    const look = () => {
      if (turn !== opening) return
      const waited = performance.now() - from
      const contact = gateway?.contact(id)
      const pane = contact && [...document.querySelectorAll('main')].find((main) => main.getAttribute('aria-label') === contact.name)
      const messages = pane?.querySelector<HTMLElement>('[role="log"]')
      const rows = messages?.querySelectorAll('[data-row-id]').length ?? 0
      const holds = contact?.kind === 'room' ? (gateway?.room(id)?.state.items.length ?? 0) : (gateway?.existingThread(id)?.state.items.length ?? 0)
      if (messages && (rows > 0 || holds === 0)) {
        // The frame that has them is drawn once this one is over.
        requestAnimationFrame(() => {
          watch('chat.shown', { ms: Math.round(performance.now() - from), kind: contact?.kind, rows, messages: holds })
          follow(messages)
        })
      } else if (waited > 15_000) watch('chat.not_shown', { ms: Math.round(waited), hidden: document.hidden })
      else requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }
  const moved = () => {
    const next = routeContactId(parseRoute(location.pathname))
    if (next === openChat) return
    openChat = next
    const now = performance.now()
    if (next && !document.hidden) show(next, now - clicked < 1_000 ? clicked : now)
  }

  let clicked = 0
  const pressed = (event: Event) => (clicked = event.timeStamp)
  // Chromium tells of every change of address, the router's own included.
  const navigation = (window as { navigation?: EventTarget }).navigation
  navigation?.addEventListener('currententrychange', moved)
  for (const name of ['click', 'keydown']) window.addEventListener(name, pressed, true)
  for (const name of inputs) window.addEventListener(name, input, { capture: true, passive: true })
  document.addEventListener('scroll', scrolled, { capture: true, passive: true })

  // The app's first Bots, counted from the start of this page.
  let looking = true
  const first = () => {
    // The connect screen has none: looking on would cost more than it tells.
    if (!looking || performance.now() > 60_000) return
    const seen = document.querySelectorAll('nav[aria-label="Chat list"] button').length
    if (seen > 0) watch('start.bots', { ms: Math.round(performance.now()), bots: app.active?.contacts.length })
    else setTimeout(first, 50)
  }
  // A chat's own window has no list.
  if (!isOwnWindow()) first()
  if (openChat && !document.hidden) show(openChat, 0)

  return () => {
    looking = false
    opening++
    list?.stop()
    navigation?.removeEventListener('currententrychange', moved)
    for (const name of ['click', 'keydown']) window.removeEventListener(name, pressed, true)
    for (const name of inputs) window.removeEventListener(name, input, true)
    document.removeEventListener('scroll', scrolled, true)
  }
}
