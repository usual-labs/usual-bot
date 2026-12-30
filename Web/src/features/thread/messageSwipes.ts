/**
 * Two fingers on a trackpad, or one on a touch screen, to the right over a message reply to it. It moves
 * the row's element itself, so a swipe's frames render nothing.
 */
import { useEffect, useRef } from 'react'
import { replyReach, SidewaysSwipe, WheelGesture } from '@/features/thread/sidewaysSwipe'
import { watch } from '@/model/watch/watch'

export interface SwipeTargets {
  /** The conversation's scroll view, what it holds, and the arrow behind a row being replied to. */
  scroller: HTMLElement
  content: HTMLElement
  arrow: HTMLElement
}

export interface SwipeOptions {
  reducedMotion: boolean
  reply: (itemId: number) => void
}

/** The fingers have lifted once a swipe says nothing for this long. */
const liftAfter = 220
const spring = 'cubic-bezier(0.25, 1.15, 0.5, 1)'

/** Whether something between `target` and the conversation is scrolled sideways, and takes a swipe to the right itself. */
export function takesSwipe(target: EventTarget | null, scroller: HTMLElement): boolean {
  for (let element = target instanceof Element ? target : null; element && element !== scroller; element = element.parentElement) {
    if (element.scrollWidth <= element.clientWidth + 1 || !/auto|scroll/.test(getComputedStyle(element).overflowX)) continue
    if (element.scrollLeft > 1) return true
  }
  return false
}

export class MessageSwipes {
  private swipe: SidewaysSwipe | null = null
  private row: HTMLElement | null = null
  /** Lifted, and still coasting: that's swallowed. */
  private released = false
  private wheel = new WheelGesture()
  private lift: ReturnType<typeof setTimeout> | undefined
  private closing: (() => void) | undefined
  private touch: { id: number; x: number; y: number } | null = null

  constructor(
    private targets: SwipeTargets,
    private options: () => SwipeOptions
  ) {}

  listen(): () => void {
    const { scroller } = this.targets
    scroller.addEventListener('wheel', this.onWheel, { passive: false })
    scroller.addEventListener('touchstart', this.onTouchStart, { passive: true })
    scroller.addEventListener('touchmove', this.onTouchMove, { passive: false })
    scroller.addEventListener('touchend', this.onTouchEnd)
    scroller.addEventListener('touchcancel', this.onTouchCancel)
    window.addEventListener('blur', this.onBlur)
    return () => {
      scroller.removeEventListener('wheel', this.onWheel)
      scroller.removeEventListener('touchstart', this.onTouchStart)
      scroller.removeEventListener('touchmove', this.onTouchMove)
      scroller.removeEventListener('touchend', this.onTouchEnd)
      scroller.removeEventListener('touchcancel', this.onTouchCancel)
      window.removeEventListener('blur', this.onBlur)
      this.finish(false)
      this.closing?.()
    }
  }

  // MARK: The trackpad

  private onWheel = (event: WheelEvent) => {
    // A mouse's wheel moves in steps, a pinch zooms, and Shift turns a wheel sideways.
    if (event.ctrlKey || event.shiftKey || event.metaKey || event.deltaMode !== 0 || Math.abs(event.deltaX) >= 100) return
    const step = this.wheel.step(event.timeStamp, Math.hypot(event.deltaX, event.deltaY))
    if (step === 'began') {
      this.finish(true)
      this.begin(event.target, false)
    }
    const { swipe } = this
    if (!swipe) return
    if (step === 'coasting') {
      if (swipe.phase === 'scrolling') return
      event.preventDefault()
      if (!this.released) this.finish(true, true)
      return
    }
    // The deltas are the content's; the fingers go the other way.
    const move = swipe.moved(-event.deltaX, -event.deltaY)
    if (move.kind === 'pass') return
    // Held too: once a page lets a gesture's first event through, the browser scrolls with the rest.
    event.preventDefault()
    if (move.kind === 'reply') this.showReply(move.distance)
    clearTimeout(this.lift)
    this.lift = setTimeout(() => this.finish(true), liftAfter)
  }

  // MARK: Fingers on the screen

  private onTouchStart = (event: TouchEvent) => {
    if (event.touches.length !== 1) return this.onTouchCancel()
    const [touch] = event.touches
    this.finish(false)
    this.touch = { id: touch.identifier, x: touch.clientX, y: touch.clientY }
    this.begin(event.target, true)
  }

  private onTouchMove = (event: TouchEvent) => {
    const { touch, swipe } = this
    const now = [...event.touches].find((each) => each.identifier === touch?.id)
    if (!touch || !swipe || !now) return
    this.touch = { id: touch.id, x: now.clientX, y: now.clientY }
    const move = swipe.moved(now.clientX - touch.x, now.clientY - touch.y)
    if (move.kind === 'reply') {
      if (event.cancelable) event.preventDefault()
      this.showReply(move.distance)
    }
  }

  private onTouchEnd = () => {
    this.touch = null
    this.finish(true)
  }

  private onTouchCancel = () => {
    this.touch = null
    this.finish(false)
  }

  private onBlur = () => this.finish(false)

  // MARK: What it shows

  private begin(target: EventTarget | null, byTouch: boolean) {
    // Closed here and not as the last one ends, so its spring isn't cut short by its own coasting.
    this.closing?.()
    const row = target instanceof Element ? target.closest<HTMLElement>('[data-swipe-reply]') : null
    this.row = row
    this.released = false
    this.swipe = new SidewaysSwipe(
      { canReply: row !== null, takesRight: takesSwipe(target, this.targets.scroller) },
      byTouch ? { decideAfter: 8, heldLater: true } : undefined
    )
  }

  private showReply(distance: number) {
    const { row, swipe } = this
    if (!row) return
    const { content, arrow } = this.targets
    const { reducedMotion } = this.options()
    const progress = Math.min(distance / replyReach, 1)
    const pull = reducedMotion ? 0 : distance
    row.style.transform = `translateX(${pull}px)`
    if (arrow.hidden) {
      arrow.hidden = false
      const from = content.getBoundingClientRect()
      const box = row.getBoundingClientRect()
      arrow.style.top = `${box.top - from.top + box.height / 2 - 16}px`
      arrow.dataset.from = String(box.left - from.left - pull)
    }
    arrow.style.left = `${Number(arrow.dataset.from) + pull / 2 - 16}px`
    arrow.style.opacity = String(progress)
    arrow.style.transform = `scale(${0.6 + 0.4 * progress})`
    const armed = swipe?.replies ?? false
    if (armed && arrow.dataset.armed === undefined && this.touch) navigator.vibrate?.(8)
    if (armed) arrow.dataset.armed = ''
    else delete arrow.dataset.armed
  }

  /** The fingers lifted (or the swipe was lost): replies if they went far enough, and everything springs back. */
  private finish(commits: boolean, coasts = false) {
    clearTimeout(this.lift)
    const { swipe, row } = this
    if (!swipe) return
    if (!coasts) this.swipe = null
    this.row = null
    if (this.released) return
    this.released = true
    if (swipe.phase === 'reply' && row) {
      const id = Number(row.dataset.itemId)
      if (commits && swipe.replies) {
        watch('chat.swipe_reply')
        this.options().reply(id)
      }
      this.springBack(row)
    }
  }

  private springBack(row: HTMLElement) {
    const { arrow } = this.targets
    const { reducedMotion } = this.options()
    row.style.transition = reducedMotion ? '' : `transform 0.3s ${spring}`
    row.style.transform = 'translateX(0)'
    arrow.style.transition = `opacity ${reducedMotion ? 0.15 : 0.3}s ease-out`
    arrow.style.opacity = '0'
    const end = () => {
      clearTimeout(timer)
      this.closing = undefined
      for (const element of [row, arrow]) {
        element.style.transition = ''
        element.style.opacity = ''
        element.style.transform = ''
      }
      arrow.hidden = true
      delete arrow.dataset.armed
    }
    const timer = setTimeout(end, 320)
    this.closing = end
  }
}

/** The swipes of a conversation: `arrow` goes inside its content. */
export function useMessageSwipes(elements: () => Omit<SwipeTargets, 'arrow'> | null, options: SwipeOptions) {
  const arrow = useRef<HTMLDivElement>(null)
  const current = useRef(options)
  current.current = options
  useEffect(() => {
    const targets = elements()
    if (!targets || !arrow.current) return
    return new MessageSwipes({ ...targets, arrow: arrow.current }, () => current.current).listen()
    // Once: the elements last as long as the conversation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return arrow
}
