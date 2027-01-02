/**
 * Opens at the first new message, or at the newest, then follows the end until the reader scrolls
 * away; a button then offers the way back, with a count or a dot when more came in. A jump (a search
 * hit, or the message a chat was marked unread from) shows its message instead, highlighted for a
 * moment. Only part of the conversation is built (`TranscriptWindow`): its newest page, earlier
 * messages a press at a time, and after a jump far up the ones around it.
 */
import { ArrowDown, Reply } from 'lucide-react'
import { type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { RowBoundary } from '@/components/RowBoundary'
import { ScrollEdge } from '@/components/ScrollEdge'
import { useReducedMotion } from '@/features/shell/navigation'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { TranscriptWindow, windowPage, windowPress, type WindowRows } from '@/model/chat/transcriptWindow'
import { watch } from '@/model/watch/watch'
import { useLabs } from '@/model/settings/labs'
import { cn } from '@/lib/utils'
import { NeedsYouPill, useAskBelow } from '@/features/thread/askBelow'
import { foundAnnouncement } from '@/features/thread/announcements'
import { useChatFinder } from '@/features/thread/chatFinder'
import { useConversationScroll } from '@/features/thread/conversationScroll'
import { dateLabels } from '@/features/thread/dateLabels'
import { useFindMarks } from '@/features/thread/findMarks'
import { LoadEarlier } from '@/features/thread/LoadEarlier'
import { MessageActionsContext } from '@/features/thread/messageActions'
import { useMessageSwipes } from '@/features/thread/messageSwipes'
import { NewMessagesPill, useNewBelow } from '@/features/thread/NewMessagesPill'
import type { Row } from '@/features/thread/transcriptRows'

/** Messages from before the ones loaded, for a chat that has them (`threadEarlier.ts`). */
export interface EarlierMessages {
  /** The last try got none. */
  failed: boolean
  /** Puts more of them before `items`; resolves to what it added. */
  load: () => Promise<readonly TranscriptItem[]>
}

export interface TranscriptProps {
  items: readonly TranscriptItem[]
  /** A reloaded transcript numbers its items afresh, so it starts over. */
  load: number
  /** How often what you were missing left a NEW line (`ChatThread.lineLoads`): at the end still, it opens again there. */
  lineLoads?: number
  /** The rows to show from `start`: `transcriptRows` with the conversation's cards and exchanges. `until` ends them short of the newest. */
  rows: (start: number, until: number | null) => Row[]
  /** Which items make a row of their own, for counting what's built. */
  counts?: WindowRows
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
  /** There's more than `items`: Load earlier messages goes on past their start. */
  earlier?: EarlierMessages
  /** Before the first message: the banner, or the hello for an empty chat. */
  header?: ReactNode
  /** The status capsule floats over the end (Settings › Labs), which leaves it room. */
  hasCapsule?: boolean
  /** Something in it waits on you, and the way down says so (Settings › Labs). */
  waits?: boolean
  label: string
}

/** Later messages are built once this little is left under what's shown. */
const laterWithin = 800
/** How long after a chat opens or loads its NEW line may still place it. */
const openingLasts = 2000

const everyRow: WindowRows = {}

export function Transcript({ items, load, lineLoads = 0, rows, counts = everyRow, renderRow, datedItems, newLine, target, onJumped, arrival, sent, received = 0, earlier, header, hasCapsule = false, waits = false, label }: TranscriptProps) {
  const reduced = useReducedMotion()
  const { scroll, chrome } = useConversationScroll()
  const { atEnd } = chrome
  const actions = useContext(MessageActionsContext)
  const arrow = useMessageSwipes(() => (scroll.element && scroll.holds ? { scroller: scroll.element, content: scroll.holds } : null), {
    reducedMotion: reduced,
    reply: (id) => {
      const item = items.find((each) => each.id === id)
      if (item) actions?.reply(item)
    }
  })
  const scroller = useMemo(() => ({ get current() { return scroll.element } }), [scroll])
  const finder = useChatFinder()
  useFindMarks(finder, scroller)
  const [built] = useState(() => {
    const window = new TranscriptWindow()
    window.reset(items)
    return window
  })
  const [, rebuild] = useReducer((count: number) => count + 1, 0)
  const [highlighted, setHighlighted] = useState<number | null>(null)
  const [hasNew, setHasNew] = useState(false)
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  /** The chat is still opening: its NEW line, once it's laid out, decides where. */
  const opening = useRef(true)

  const linesBefore = useRef(lineLoads)
  if (linesBefore.current !== lineLoads) {
    linesBefore.current = lineLoads
    if (scroll.follower.follows) {
      built.reset(items)
      scroll.follower.moved = false
      opening.current = true
    }
  }

  // A reloaded transcript (or one emptied) starts over, before it's drawn: at its NEW line if you
  // haven't moved the chat since it opened, otherwise at the newest page.
  const empty = items.length === 0
  const copy = `${load}|${empty}`
  const copyBefore = useRef(copy)
  if (copyBefore.current !== copy) {
    copyBefore.current = copy
    if (scroll.follower.moved) built.showNewest(items)
    else {
      built.reset(items)
      opening.current = true
    }
    scroll.follower.follows = true
  }

  const start = built.start(items, newLine, counts)
  const hasLater = built.hasLater(items)
  scroll.follower.endIsBuilt = !hasLater
  const dates = dateLabels(datedItems)
  const { replyBubbles } = useLabs()

  const toLatest = (smooth: boolean) => {
    const replaced = built.needsNewestPage(items)
    if (replaced) {
      built.showNewest(items)
      scroll.follower.endIsBuilt = true
      rebuild()
    }
    scroll.toEnd(smooth && !replaced && !reduced)
  }
  const latest = useRef(toLatest)
  latest.current = toLatest

  // MARK: Where it opens

  useEffect(() => {
    const timer = setTimeout(() => (opening.current = false), openingLasts)
    return () => clearTimeout(timer)
  }, [copy, lineLoads])
  useLayoutEffect(() => {
    if (!opening.current || newLine === null || target !== null || scroll.follower.moved) return
    const line = scroll.element?.querySelector<HTMLElement>('[data-new-line]')
    if (!line) return
    opening.current = false
    scroll.open(line)
    watch('chat.opens', { at: scroll.follower.follows ? 'end' : 'line' })
  })

  // MARK: What's built

  // Later messages come in as you scroll down from a jump far up.
  scroll.onMove = () => {
    if (!built.hasLater(items) || scroll.below > laterWithin) return
    built.showLater(windowPage, items)
    rebuild()
  }

  const showEarlier = () => {
    const began = performance.now()
    scroll.leaveEnd()
    const moved = scroll.still()
    built.showEarlier(windowPress, items, newLine, counts)
    setLoadingEarlier(false)
    requestAnimationFrame(() => watch('chat.earlier', { ms: Math.round(performance.now() - began), total: items.length }))
    // Once its pictures have had time to come: what you were reading should be where it was. Left out if you scrolled.
    setTimeout(() => watch('chat.earlier_settled', { moved_px: moved() }), 1500)
    // The next press finds its messages here.
    if (built.start(items, newLine, counts) < windowPress) void earlier?.load()
  }
  const showsEarlier = useRef(showEarlier)
  showsEarlier.current = showEarlier
  // Drawn as loading first: building the rows holds the page a moment.
  const showEarlierSoon = () => requestAnimationFrame(() => setTimeout(() => showsEarlier.current()))
  /** A page came for a press; it shows once it's among `items`. */
  const pageCame = useRef(false)
  const loadEarlier = () => {
    setLoadingEarlier(true)
    if (from > 0 || !earlier) return void showEarlierSoon()
    void earlier.load().then((added) => {
      pageCame.current = added.length > 0
      if (pageCame.current) return rebuild()
      setLoadingEarlier(false)
      announce('Couldn’t load earlier messages')
    })
  }
  useEffect(() => {
    if (!pageCame.current || built.start(items, newLine, counts) === 0) return
    pageCame.current = false
    showEarlierSoon()
  })

  // MARK: What arrives

  // Your message brings the end back into view.
  const sentBefore = useRef(sent)
  useEffect(() => {
    if (sent > sentBefore.current) latest.current(true)
    sentBefore.current = sent
  }, [sent])

  // Something arrived while you read further up: the way back gets a dot.
  const arrivalBefore = useRef(arrival)
  useEffect(() => {
    if (arrival !== arrivalBefore.current && !atEnd) setHasNew(true)
    arrivalBefore.current = arrival
  }, [arrival, atEnd])
  useEffect(() => {
    if (atEnd) setHasNew(false)
  }, [atEnd])

  // Messages from others that came in since you left the end, for the pill that counts them.
  const newBelow = useNewBelow(received, load, atEnd)
  const ask = useAskBelow(scroll, waits, reduced)

  // MARK: Jumps

  // The jump: its message in the middle, outlined unless Find marks it, said to screen readers, then let go.
  const found = target !== null && items.some((item) => item.id === target)
  if (found && target !== null) built.go(target, items, counts)
  useEffect(() => {
    if (target === null || !found) return
    const item = items.find((candidate) => candidate.id === target)
    opening.current = false
    scroll.follower.moved = true
    scroll.leaveEnd()
    setHighlighted(finder?.outlines(target) === false ? null : target)
    rebuild()
    if (item) announce(foundAnnouncement(item))
    // After the row is built: letting go of the jump re-renders the conversation without it.
    const frame = requestAnimationFrame(() => {
      const element = scroll.element?.querySelector<HTMLElement>(`[data-row-id="${target}"]`)
      if (element) scroll.center(element)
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

  const from = found ? built.start(items, newLine, counts) : start
  const later = found ? built.hasLater(items) : hasLater
  const shown = rows(from, later ? built.end(items) : null)
  return (
    // A layer of its own: the page goes on under the message box, and nothing in it may show over that.
    <div className="relative isolate h-full min-h-0">
      <div
        ref={scroll.setScroller}
        role="log"
        aria-label={label}
        aria-live="off"
        tabIndex={-1}
        className="thin-scroll h-[calc(100%+var(--chat-under-box))] overflow-x-hidden overflow-y-auto overscroll-x-contain scroll-pt-(--chat-top) scroll-pb-(--chat-under-box) outline-none [overflow-anchor:none]"
      >
        <div ref={scroll.setContent} className={cn('relative mx-auto flex w-full max-w-(--column-max) flex-col px-4 pt-[calc(var(--chat-top)+16px)] phone:px-3', replyBubbles ? 'gap-[16px]' : 'gap-3 phone:gap-4', hasCapsule ? 'pb-[calc(var(--chat-under-box)+40px)]' : 'pb-[calc(var(--chat-under-box)+24px)]')}>
          <div ref={arrow} hidden aria-hidden="true" className="group/arrow absolute z-0 flex size-8 items-center justify-center text-secondary-ink data-armed:text-ink [&[hidden]]:hidden">
            <Reply className="size-[15px]" strokeWidth={2.5} />
          </div>
          {from === 0 && !earlier ? header : <LoadEarlier loading={loadingEarlier} failed={from === 0 && earlier?.failed === true} onLoad={loadEarlier} />}
          {shown.map((row) => {
            const id = row.kind === 'item' || row.kind === 'exchange' ? row.id : null
            // An exchange folded into one line gets the NEW line when it holds that message.
            const lineAbove = newLine !== null && (row.kind === 'exchange' ? items.slice(row.exchange.start, row.exchange.end).some((item) => item.id === newLine) : id === newLine)
            return (
              <div key={row.id} data-row="" data-row-id={id ?? undefined} className={cn('relative flex flex-col gap-2 empty:hidden', replyBubbles ? 'has-[>[data-slot=status-row]]:-mt-[16px]' : 'has-[>[data-slot=status-row]]:-mt-3 phone:has-[>[data-slot=status-row]]:-mt-4', id !== null && highlighted === id && 'found-row')}>
                {lineAbove && <NewMessagesLine />}
                <RowBoundary>{renderRow(row, dates)}</RowBoundary>
              </div>
            )
          })}
        </div>
      </div>
      <ScrollEdge side="top" className="top-0 h-[calc(var(--chat-top)+16px)] [--blur:var(--chat-blur)] [--dim:var(--chat-dim)] [--fade:var(--chat-fade)]" />
      {/* Above the fade at the message box (`ComposerFloor`): 16 px over the box or its bars, 12 px over the capsule there. */}
      {chrome.isAway && (
        <div className={cn('pointer-events-none absolute inset-x-0 flex justify-center', hasCapsule ? 'bottom-[calc(48px-var(--box-room))]' : 'bottom-[calc(16px-var(--box-room))]')}>
          {ask.isBelow ? (
            <NeedsYouPill onJump={() => ask.go() || toLatest(true)} />
          ) : newBelow.count > 0 ? (
            <NewMessagesPill
              count={newBelow.count}
              onJump={() => toLatest(true)}
              onDismiss={() => {
                newBelow.dismiss()
                setHasNew(false)
              }}
            />
          ) : (
            <button
              type="button"
              aria-label="Jump to latest message"
              aria-description={hasNew ? 'New messages' : undefined}
              title="Jump to latest message"
              onClick={() => toLatest(true)}
              className="pointer-events-auto relative flex size-9 items-center justify-center rounded-full bg-floating text-ink shadow-float outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <ArrowDown className="size-4" aria-hidden="true" />
              {hasNew && <span aria-hidden="true" className="absolute top-0 right-0 size-2.5 rounded-full border-2 border-floating bg-new-line" />}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** The NEW line above the first reply you hadn't read when you opened the chat or room. */
export function NewMessagesLine() {
  return (
    <div data-new-line="" role="heading" aria-level={3} aria-label="New messages" className="flex items-center gap-3 pt-2 select-none">
      <span className="h-px flex-1 bg-new-line/60" />
      <span aria-hidden="true" className="text-[12px] font-medium tracking-[0.6px] text-new-line uppercase">
        New
      </span>
      <span className="h-px flex-1 bg-new-line/60" />
    </div>
  )
}

/** A date between messages. */
export function DateLabel({ text }: { text: string }) {
  return (
    <h3 className="w-full pt-2 text-center text-[12px] select-none font-normal text-secondary-ink">
      {text}
    </h3>
  )
}
