/**
 * Port of UsualUI/Thread/ComposerBars.swift and ComposerFloor.swift.
 *
 * What sits above a chat's message box. On a phone they fold into one strip (`BarStrip`): the first
 * by rank shows in full, and "+N" shows the rest. Five stacked bars left a phone a few lines of
 * chat. A wide window keeps them stacked in the order they always had.
 *
 * Each bar sits in a `data-composer-bar` wrapper that hides while the bar renders nothing, so the
 * frame can tell from the page whether any bar shows (`composerFrameRoom`), as the Mac's
 * `showsOverComposer` does, without every bar saying so ahead.
 */
import { ChevronDown } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * A bar's place, by kind. Phone: something waiting on you, then the connection, paused, running
 * work, and last the notices. Wide: the order the stack has always had, Stop's failure beside the
 * Stop button it's about. A side question waits near the top once it has an answer to read.
 */
const phoneRank: Record<string, number> = {
  computerAsk: 0,
  stopFailed: 1,
  sideQuestionAnswered: 2,
  connection: 3,
  paused: 4,
  queue: 5,
  backgroundTasks: 6,
  goal: 7,
  processes: 8,
  branches: 9,
  sideQuestions: 10,
  planLimit: 11,
  allowed: 12
}

const wideRank: Record<string, number> = {
  computerAsk: 0,
  connection: 1,
  paused: 2,
  planLimit: 3,
  goal: 4,
  backgroundTasks: 5,
  processes: 6,
  branches: 7,
  sideQuestions: 8,
  sideQuestionAnswered: 8,
  queue: 9,
  stopFailed: 10,
  allowed: 11
}

export interface ComposerBar {
  /** Unique among the bars, for React. */
  key: string
  /** Its kind, which decides its place (`phoneRank`, `wideRank`); a kind not listed goes last. */
  kind: string
  node: ReactNode
}

/** `bars` in their order, those of one rank keeping theirs. */
export function orderedBars<Bar extends Pick<ComposerBar, 'kind'>>(bars: readonly Bar[], phone: boolean): Bar[] {
  const ranks = phone ? phoneRank : wideRank
  const rank = (bar: Bar) => ranks[bar.kind] ?? Number.MAX_SAFE_INTEGER
  return bars
    .map((bar, index) => ({ bar, index }))
    .sort((lhs, rhs) => rank(lhs.bar) - rank(rhs.bar) || lhs.index - rhs.index)
    .map(({ bar }) => bar)
}

/** One bar, hidden while it renders nothing. */
export function BarSlot({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div data-composer-bar="" className={cn('empty:hidden', className)}>
      {children}
    </div>
  )
}

/** The bars above a chat's box: stacked in a wide window, one strip on a phone. Pass only those that show. */
export function ComposerBars({ bars, phone, chatId }: { bars: readonly ComposerBar[]; phone: boolean; chatId: string }) {
  const ordered = orderedBars(bars, phone)
  if (phone) return <BarStrip key={chatId} bars={ordered} />
  return (
    <>
      {ordered.map((bar) => (
        <BarSlot key={bar.key}>{bar.node}</BarSlot>
      ))}
    </>
  )
}

/**
 * Phone: the bars above the message box as one strip. The first shows as it would alone, each
 * keeping its own actions and ✕; "+N" beside it shows the rest above it, the next most important
 * nearest, and scrolls them past a few. One bar alone looks as it always did. Keyed by chat, so the
 * next chat's strip starts folded.
 */
function BarStrip({ bars }: { bars: readonly ComposerBar[] }) {
  const [open, setOpen] = useState(false)
  // Back to one bar when the others go.
  const several = bars.length > 1
  useEffect(() => {
    if (!several) setOpen(false)
  }, [several])
  const [first, ...rest] = bars
  if (!first) return null
  return (
    <>
      {open && several && (
        // Reversed, so the next most important sits nearest the strip, and the list opens scrolled to it.
        <div className="thin-scroll flex max-h-[200px] flex-col-reverse gap-1.5 overflow-y-auto">
          {rest.map((bar) => (
            <BarSlot key={bar.key}>{bar.node}</BarSlot>
          ))}
        </div>
      )}
      <div className="flex items-start gap-1.5">
        <BarSlot className="min-w-0 flex-1">{first.node}</BarSlot>
        {several && (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-label={open ? 'Show fewer' : `${rest.length} more`}
            aria-description={open ? 'Hides the other bars above the message box' : 'Shows the other bars above the message box'}
            aria-expanded={open}
            className="flex h-[34px] min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-floating px-2.5 text-[13px] font-semibold text-ink tabular-nums shadow-float outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {open ? <ChevronDown className="size-3.5" aria-hidden="true" /> : `+${rest.length}`}
          </button>
        )}
      </div>
    </>
  )
}

/**
 * The room above the box (UsualUI/Thread/ThreadPane.swift, PR #178): in a wide window 28 px with no
 * bar over the box and 8 px under bars, so the conversation stays as close to them as before and
 * only an empty space over the box grows; 8 px on a phone.
 */
export function composerFrameRoom(phone: boolean): string {
  return phone ? 'pt-2' : 'pt-7 has-[[data-composer-bar]:not(:empty)]:pt-2'
}

/**
 * The pane's colour from the frame's top fading out over 24 px of the conversation's end, so the
 * chat fades out behind the bars and box rather than stopping at a line. Clicks and scrolls go
 * through to the conversation.
 */
export function ComposerFloor() {
  return <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 -top-6 h-6 bg-linear-to-b from-pane/0 to-pane" />
}
