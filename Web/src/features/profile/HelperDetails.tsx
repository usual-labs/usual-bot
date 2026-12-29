/** What opens under a running helper in the profile's Running: what it wrote lately, and a message to it. */
import { LoaderCircle } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Helper } from '@/model/chat/liveActivity'
import { type HelperOutput } from '@/model/chat/threadHelpers'
import { useModel } from '@/model/observable'
import { ReportPeek } from '@/features/thread/FoldedLines'

/** How often what it wrote is read again while it's open. */
const rereadEvery = 4000

export function HelperDetails({ helper, thread }: { helper: Helper; thread: ChatThread }) {
  useModel(thread)
  const [output, setOutput] = useState<HelperOutput | null>(null)
  const [hasRead, setHasRead] = useState(false)
  const readOnce = useRef(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    // Only while it's open: closing it, or the helper ending, ends this.
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const read = async () => {
      const latest = await thread.helperOutput(helper.id)
      if (cancelled) return
      if (latest !== null || !readOnce.current) setOutput(latest)
      readOnce.current = true
      setHasRead(true)
      timer = setTimeout(() => void read(), rereadEvery)
    }
    void read()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [thread, helper.id])

  const busy = thread.busyHelpers.has(helper.id)
  const send = (event?: FormEvent) => {
    event?.preventDefault()
    if (message.trim() === '') return
    thread.steerHelper(helper.id, message)
    setMessage('')
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {helper.steer && <p className="line-clamp-3 text-[12px] text-secondary-ink">You told it: {helper.steer}</p>}
      {output ? (
        <>
          {output.isCut && <p className="text-[11.5px] text-secondary-ink">Earlier output isn’t shown.</p>}
          <ReportPeek text={output.text} style="code" />
        </>
      ) : hasRead ? (
        <p className="text-[12px] text-secondary-ink">Nothing written yet</p>
      ) : (
        <LoaderCircle className="size-3.5 animate-spin text-secondary-ink" aria-label="Loading" />
      )}
      {!thread.canControl(helper) ? (
        <p className="text-[12px] text-secondary-ink">Reconnect to your gateway to stop or steer it.</p>
      ) : (
        <form onSubmit={send} className="flex items-center gap-2">
          <Input
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder={helper.acceptsSteer === false ? 'It can’t take a message right now' : 'Tell this helper something'}
            aria-description="It reads this once its current step is done."
            disabled={helper.acceptsSteer === false || busy}
            className="h-8 text-[13px]"
          />
          {busy ? (
            <LoaderCircle className="size-3.5 shrink-0 animate-spin text-secondary-ink" aria-label="Working" />
          ) : (
            <button type="submit" disabled={message.trim() === ''} aria-label={`Send to ${helper.goal}`} className="shrink-0 cursor-pointer rounded-md text-[12px] font-semibold text-ink outline-none hover:opacity-80 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-40">
              Send
            </button>
          )}
        </form>
      )}
    </div>
  )
}
