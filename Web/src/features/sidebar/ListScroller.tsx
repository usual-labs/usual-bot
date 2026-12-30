/**
 * The chat list's own scrolling: it goes on under the buttons above it and what's below, and fades there
 * (`ScrollEdge`), as a chat does. Both must sit above it (`relative z-10`).
 */
import { type ReactNode, useRef } from 'react'
import { ScrollEdge } from '@/components/ScrollEdge'
import { useScrollEdges } from '@/components/scrollEdges'
import { cn } from '@/lib/utils'

/** `room`: how far it goes on, as `[--list-above:…]`, the height of what's above, and `[--list-below:…]`, less than what's below. */
export function ListScroller({ room, className, children }: { room: string; className?: string; children: ReactNode }) {
  const nav = useRef<HTMLElement>(null)
  useScrollEdges(nav)
  return (
    <div data-edges className={cn('relative isolate min-h-0 flex-1 [--edge:var(--window)]', room)}>
      <nav
        ref={nav}
        aria-label="Chat list"
        className="thin-scroll absolute inset-x-0 -top-(--list-above) -bottom-(--list-below) scroll-pt-(--list-above) scroll-pb-(--list-below) overflow-x-hidden overflow-y-auto pt-(--list-above) pb-(--list-below)"
      >
        <div className={className}>{children}</div>
      </nav>
      <ScrollEdge side="top" className="-top-(--list-above) h-[calc(var(--list-above)+10px)]" />
      {/* The scroll bar stays clear of it. */}
      <ScrollEdge side="bottom" className="right-2.5 -bottom-(--list-below) h-[calc(var(--list-below)+12px)]" />
    </div>
  )
}
