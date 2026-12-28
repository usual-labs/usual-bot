/**
 * Port of `ConnectionNotice` in UsualUI/Thread/LinkNotes.swift: above the message box, once the
 * gateway has been out of reach for 10 seconds, a strip says why and that what's shown is the chat as
 * last loaded, with Retry while there's a network. The draft stays in the box meanwhile.
 */
import { WifiOff, Wifi } from 'lucide-react'
import { useEffect, useState } from 'react'
import { errorWords } from '@/gateway/errors'
import { type LinkState, linkStripDelayMs } from '@/gateway/linkStatus'
import { serverGone } from '@/lib/desktop'

/** "Can't reach your gateway. This is Forge's chat as of 14:05." */
export function connectionNoticeText(state: Pick<LinkState, 'hasNetwork' | 'problem'>, subject: string, asOf: number | null, now = Date.now()): string {
  // The page reaches the gateway through our server: when the server is what's gone, say so.
  const problem = !state.hasNetwork ? 'No network.' : state.problem === errorWords.serverUnreachable ? serverGone : 'Can’t reach your gateway.'
  if (asOf === null) return `${problem} This is ${subject} as last loaded.`
  const date = new Date(asOf)
  const today = date.toDateString() === new Date(now).toDateString()
  const time = today ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  return `${problem} This is ${subject} as of ${time}.`
}

/** Whether the strip shows: the gateway has been out of reach for 10 seconds. `from`: only the time since then counts, and `null` is not yet. */
export function useConnectionNoticed(state: LinkState, from: number | null = 0): boolean {
  const [shown, setShown] = useState(false)
  const since = state.offlineSince === null || from === null ? null : Math.max(state.offlineSince, from)
  useEffect(() => {
    if (since === null) return setShown(false)
    const waited = Date.now() - since
    if (waited >= linkStripDelayMs) return setShown(true)
    setShown(false)
    const timer = setTimeout(() => setShown(true), linkStripDelayMs - waited)
    return () => clearTimeout(timer)
  }, [since])
  return shown && state.applies && !state.isOnline
}

export function ConnectionNotice({ state, subject, asOf, onRetry }: { state: LinkState; subject: string; asOf: number | null; onRetry: () => void }) {
  if (!useConnectionNoticed(state)) return null
  const Icon = state.hasNetwork ? Wifi : WifiOff
  return (
    <div role="status" className="flex items-baseline gap-2 rounded-[18px] border border-border bg-floating py-2 pr-3 pl-3.5 shadow-float">
      <Icon className="size-3 shrink-0 translate-y-0.5 text-needs-you-ink" aria-hidden="true" />
      <p className="flex-1 text-[12.5px] text-ink">{connectionNoticeText(state, subject, asOf)}</p>
      {state.hasNetwork && (
        <button
          type="button"
          onClick={onRetry}
          aria-description="Tries your gateway again now"
          className="cursor-pointer rounded-md px-1 text-[12.5px] font-semibold text-ink outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          Retry
        </button>
      )}
    </div>
  )
}
