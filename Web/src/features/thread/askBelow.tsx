/** The way back down while something further down waits on you: the same button as the count of new messages and the plain arrow, in another look. */
import { ArrowDown } from 'lucide-react'
import { useCallback, useLayoutEffect, useState } from 'react'
import type { ConversationScroller } from '@/features/thread/conversationScroll'

const askIn = (page: HTMLElement | null) => page?.querySelector('[data-waiting-cards]')?.closest<HTMLElement>('[data-row]') ?? null

/** This much of it in sight is enough to know it's there. */
const inSight = 60

/** Whether what `waits` is below what's on screen, or not built yet, and the way to it. */
export function useAskBelow(scroll: ConversationScroller, waits: boolean, isCalm: boolean): { isBelow: boolean; go: (() => boolean) } {
  const [isBelow, setBelow] = useState(false)
  useLayoutEffect(() => {
    const page = scroll.element
    if (!waits || !page) return setBelow(false)
    const look = () => {
      const ask = askIn(page)
      setBelow(!ask || ask.getBoundingClientRect().top > page.getBoundingClientRect().bottom - inSight)
    }
    look()
    page.addEventListener('scroll', look, { passive: true })
    return () => page.removeEventListener('scroll', look)
  }, [scroll, waits])
  const go = useCallback(() => {
    const ask = askIn(scroll.element)
    ask?.scrollIntoView({ block: 'center', behavior: isCalm ? 'auto' : 'smooth' })
    return ask !== null
  }, [scroll, isCalm])
  return { isBelow, go }
}

export function NeedsYouPill({ onJump }: { onJump: () => void }) {
  return (
    <button
      type="button"
      aria-label="Needs you. Show what the Bot needs"
      onClick={onJump}
      className="row-fill pointer-events-auto flex h-[30px] items-center gap-1.5 rounded-full border border-needs-you-ink/40 bg-needs-you-fill px-3 text-[13px] font-semibold text-needs-you-ink shadow-float outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <ArrowDown className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
      Needs you
    </button>
  )
}
