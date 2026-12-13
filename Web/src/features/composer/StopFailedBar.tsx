/**
 * Port of UsualUI/Thread/StopFailedBar.swift.
 *
 * Stop didn't reach Hermes, so the reply runs on. Retry asks again; the bar goes once the reply
 * ends, however it ends.
 */
import { CircleAlert } from 'lucide-react'
import type { ChatThread } from '@/model/chat/ChatThread'

export function StopFailedBar({ thread }: { thread: ChatThread }) {
  if (thread.stopFailure === null) return null
  return (
    <div role="status" className="flex items-baseline gap-2 rounded-[18px] bg-floating py-2 pr-2.5 pl-3.5 shadow-float">
      <CircleAlert className="size-3 shrink-0 translate-y-0.5 text-secondary-ink" aria-hidden="true" />
      <p className="line-clamp-2 flex-1 text-[12.5px] text-ink">Couldn’t stop the reply: {thread.stopFailure}</p>
      <button
        type="button"
        disabled={!thread.canSend}
        onClick={() => thread.stop()}
        aria-label="Retry Stop"
        aria-description="Asks Hermes again to stop the reply"
        className="shrink-0 cursor-pointer rounded-md px-1 text-[12.5px] font-semibold text-ink outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-40 disabled:no-underline"
      >
        Retry
      </button>
    </div>
  )
}
