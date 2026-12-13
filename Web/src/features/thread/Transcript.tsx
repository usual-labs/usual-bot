/**
 * Port of UsualUI/Thread/ConversationScroll.swift, TranscriptWindow.swift, EdgeScrim.swift and the
 * conversation half of TranscriptView.swift, for chats and rooms alike.
 *
 * Open at the newest message, then follow it until the reader scrolls away; a button then offers
 * the way back, with a dot when more came in. A jump (a search hit, or the message a chat was
 * marked unread from) shows its message instead, highlighted for a moment. Only the newest
 * messages are built; earlier ones are added as you scroll up to them, keeping your place.
 */
import { ArrowDown } from 'lucide-react'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStickToBottom } from 'use-stick-to-bottom'
import { announce } from '@/components/announce'
import { RowBoundary } from '@/components/RowBoundary'
import { Tip } from '@/components/ui/tooltip'
import { useReducedMotion } from '@/features/shell/navigation'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { cn } from '@/lib/utils'
import { dateLabels } from '@/features/thread/dateLabels'
import { foundAnnouncement } from '@/features/thread/announcements'
import { FindMarkBar } from '@/features/thread/ChatFindBars'
import { NewMessagesPill, useNewBelow } from '@/features/thread/NewMessagesPill'
import { type Row, newestPage, showingEarlier, windowStart } from '@/features/thread/transcriptRows'

export interface TranscriptProps {
  items: readonly TranscriptItem[]
  /** A reloaded transcript numbers its items afresh, so it starts over at the newest message. */
  load: number
  /** The rows to show from `start`: `transcriptRows` with the conversation's cards and exchanges. */
  rows: (start: number) => Row[]
  /** One row's view. `dates` are the labels above the items that get one. */
  renderRow: (row: Row, dates: ReadonlyMap<number, string>) => ReactNode
  /** Which items count for date labels: tool lines hidden from the chat pass theirs to the next one shown. */
  datedItems: readonly TranscriptItem[]
  /** Where the NEW line goes, by item ID. */
  newLine: number | null
  /** A message to show and highlight, once. */
  target: number | null
  onJumped: () => void
  /** Changes when something arrives at the end of the conversation, which it follows while you're at the end. */
  arrival: string
  /** How many messages you've sent: one more brings the end back into view. */
  sent: number
  /** How many messages others sent (Bots, room members, routines): counted in the pill while you read further up. */
  received?: number
  /** Before the first message: the banner, or the hello for an empty chat. */
  header?: ReactNode
  label: string
}

export function Transcript({ items, load, rows, renderRow, datedItems, newLine, target, onJumped, arrival, sent, received = 0, header, label }: TranscriptProps) {
  const reduced = useReducedMotion()
  const stick = useStickToBottom({ initial: 'instant', resize: 'instant' })
  const [firstId, setFirstId] = useState<number | null>(() => newestPage(items))
  const [highlighted, setHighlighted] = useState<number | null>(null)
  /** The message a jump went to, kept in what's built after the jump is let go. */
  const [kept, setKept] = useState<number | null>(null)
  const [hasNew, setHasNew] = useState(false)
  const keep = useRef<{ height: number; top: number } | null>(null)
  const topSentinel = useRef<HTMLDivElement>(null)
  const start = windowStart(items, firstId, target ?? kept ?? newLine)
  const dates = dateLabels(datedItems)

  // A reloaded transcript (or one emptied) starts over at the newest page.
  const empty = items.length === 0
  useEffect(() => {
    setFirstId(newestPage(items))
    setKept(null)
    void stick.scrollToBottom('instant')
    // Only a new load or a transcript emptying or filling starts over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, empty])

  // The conversation follows its end as the space under the header changes too: the message box
  // grows with what floats above it (the goal, the queue), which would otherwise hide the newest lines.
  const following = useRef(stick.isAtBottom)
  following.current = stick.isAtBottom
  const toEnd = useRef(stick.scrollToBottom)
  toEnd.current = stick.scrollToBottom
  useEffect(() => {
    const scroller = stick.scrollRef.current
    if (!scroller) return
    let height = scroller.clientHeight
    const observer = new ResizeObserver(() => {
      if (scroller.clientHeight !== height && following.current) void toEnd.current('instant')
      height = scroller.clientHeight
    })
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [stick.scrollRef])

  // Your message brings the end back into view.
  const sentBefore = useRef(sent)
  useEffect(() => {
    if (sent > sentBefore.current) void stick.scrollToBottom(reduced ? 'instant' : 'smooth')
    sentBefore.current = sent
  }, [sent, stick, reduced])

  // Something arrived while you read further up: the way back gets a dot.
  const arrivalBefore = useRef(arrival)
  useEffect(() => {
    if (arrival !== arrivalBefore.current && !stick.isAtBottom) setHasNew(true)
    arrivalBefore.current = arrival
  }, [arrival, stick.isAtBottom])
  useEffect(() => {
    if (stick.isAtBottom) setHasNew(false)
  }, [stick.isAtBottom])

  // Messages from others that came in since you left the end, for the pill that counts them.
  const newBelow = useNewBelow(received, load, stick.isAtBottom)

  // Earlier messages are added above as you near the top; your place stays where it was.
  useEffect(() => {
    const sentinel = topSentinel.current
    const scroller = stick.scrollRef.current
    if (!sentinel || !scroller || start <= 0) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        const next = showingEarlier(items, firstId, undefined, target ?? kept ?? newLine)
        if (next === null) return
        keep.current = { height: scroller.scrollHeight, top: scroller.scrollTop }
        setFirstId(next)
      },
      { root: scroller, rootMargin: '600px 0px 0px 0px' }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [items, firstId, start, target, kept, newLine, stick.scrollRef])

  useLayoutEffect(() => {
    const scroller = stick.scrollRef.current
    const place = keep.current
    if (!scroller || !place) return
    keep.current = null
    scroller.scrollTop = place.top + (scroller.scrollHeight - place.height)
  }, [firstId, stick.scrollRef])

  // The jump: its message in the middle, highlighted, said to screen readers, then let go.
  const found = target !== null && items.some((item) => item.id === target)
  useEffect(() => {
    if (target === null || !found) return
    const item = items.find((candidate) => candidate.id === target)
    stick.stopScroll()
    setKept(target)
    setHighlighted(target)
    if (item) announce(foundAnnouncement(item))
    // After the row is built: letting go of the jump re-renders the conversation without it.
    const frame = requestAnimationFrame(() => {
      const element = stick.scrollRef.current?.querySelector<HTMLElement>(`[data-row-id="${target}"]`)
      element?.scrollIntoView({ block: 'center', behavior: 'instant' })
      onJumped()
    })
    return () => cancelAnimationFrame(frame)
    // Taken once per target; the items it's found in may still be loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, found])
  useEffect(() => {
    if (highlighted === null) return
    const timer = setTimeout(() => setHighlighted(null), 2500)
    return () => clearTimeout(timer)
  }, [highlighted])

  const shown = rows(start)
  return (
    <div className="relative h-full min-h-0">
      <div ref={stick.scrollRef} role="log" aria-label={label} aria-live="off" tabIndex={-1} className="thin-scroll h-full overflow-x-hidden overflow-y-auto outline-none [overflow-anchor:none]">
        {/* Its first lines below Find's bars and the pinned bar while they show (`--find-bars`). */}
        <div ref={stick.contentRef} className="mx-auto flex w-full max-w-(--column-max) flex-col gap-4 px-4 pt-[calc(1rem+var(--find-bars,0px))] pb-6 max-[699.98px]:px-3">
          <div ref={topSentinel} aria-hidden="true" className="h-px" />
          {start === 0 && header}
          {shown.map((row) => {
            const id = row.kind === 'item' || row.kind === 'exchange' ? row.id : null
            // An exchange folded into one line gets the NEW line when it holds that message.
            const lineAbove = newLine !== null && (row.kind === 'exchange' ? items.slice(row.exchange.start, row.exchange.end).some((item) => item.id === newLine) : id === newLine)
            return (
              <div key={row.id} data-row-id={id ?? undefined} className={cn('relative flex flex-col gap-2', id !== null && highlighted === id && 'found-row')}>
                {row.kind === 'item' && <FindMarkBar item={row.id} />}
                {lineAbove && <NewMessagesLine />}
                <RowBoundary>{renderRow(row, dates)}</RowBoundary>
              </div>
            )
          })}
        </div>
      </div>
      <div aria-hidden="true" className="edge-scrim-top pointer-events-none absolute inset-x-0 top-0 h-4" />
      {/* Above the message box's fade, over a fade of its own: on the text itself it read as part of it. */}
      {!stick.isAtBottom && newBelow.count > 0 && (
        <div className="edge-scrim-bottom pointer-events-none absolute inset-x-0 bottom-0 flex justify-center pt-6 pb-7">
          <NewMessagesPill
            count={newBelow.count}
            onJump={() => void stick.scrollToBottom(reduced ? 'instant' : 'smooth')}
            onDismiss={() => {
              newBelow.dismiss()
              setHasNew(false)
            }}
          />
        </div>
      )}
      {!stick.isAtBottom && newBelow.count === 0 && (
        <div className="edge-scrim-bottom pointer-events-none absolute inset-x-0 bottom-0 flex justify-center pt-6 pb-7">
          <Tip text="Jump to latest message">
            <button
              type="button"
              aria-label="Jump to latest message"
              aria-description={hasNew ? 'New messages' : undefined}
              onClick={() => void stick.scrollToBottom(reduced ? 'instant' : 'smooth')}
              className="pointer-events-auto relative flex size-9 cursor-pointer items-center justify-center rounded-full bg-floating text-ink shadow-float outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <ArrowDown className="size-4" aria-hidden="true" />
              {hasNew && <span aria-hidden="true" className="absolute top-0 right-0 size-2.5 rounded-full border-2 border-floating bg-new-line" />}
            </button>
          </Tip>
        </div>
      )}
    </div>
  )
}

/** The NEW line above the first reply you hadn't read when you opened the chat or room. */
export function NewMessagesLine() {
  return (
    <div role="heading" aria-level={3} aria-label="New messages" className="flex items-center gap-3 pt-2">
      <span className="h-px flex-1 bg-new-line/60" />
      <span aria-hidden="true" className="text-[12px] font-semibold tracking-[0.6px] text-new-line uppercase">
        New
      </span>
      <span className="h-px flex-1 bg-new-line/60" />
    </div>
  )
}

/** A date between messages. */
export function DateLabel({ text }: { text: string }) {
  return (
    <h3 className="w-full pt-2 text-center text-[12px] font-normal text-secondary-ink">
      {text}
    </h3>
  )
}
