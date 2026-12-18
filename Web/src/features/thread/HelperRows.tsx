/**
 * Port of UsualUI/Thread/HelperRows.swift and LiveCards.swift's `HelperLine`: a turn's helpers, folded
 * into one line. A running helper says what it was asked, how long it has run and on what model, and
 * opens onto its latest step, what it wrote lately, a message to it and Stop. A finished one says how
 * it ended and how long it took.
 */
import { CircleCheck, CircleDashed, CircleStop, CircleX, GitBranch, LoaderCircle } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Helper } from '@/model/chat/liveActivity'
import { type HelperOutput } from '@/model/chat/threadHelpers'
import { useModel } from '@/model/observable'
import { doing, duration } from '@/features/thread/activitySummary'
import { FoldedRow, LiveRow, ReportPeek } from '@/features/thread/FoldedLines'

const helperState: Record<Helper['status'], string> = { running: 'Working', done: 'Finished', failed: 'Failed', stopped: 'Stopped' }

/** What it's doing now, from the tool it used last. */
function step(helper: Helper): string | null {
  return helper.tool ? [doing(helper.tool), helper.detail].filter(Boolean).join(' · ') : null
}

function summary(helpers: readonly Helper[]): string {
  const running = helpers.filter((helper) => helper.status === 'running')
  const failed = helpers.filter((helper) => helper.status === 'failed').length
  const ended = helpers.length - running.length - failed
  let line = running.length === 0 ? (helpers.length === 1 ? '1 helper finished' : `${helpers.length} helpers finished`) : running.length === 1 ? '1 helper working' : `${running.length} helpers working`
  if (running.length > 0 && ended > 0) line += ` · ${ended} finished`
  if (failed > 0) line += ` · ${failed} failed`
  const tool = running[running.length - 1]?.tool
  if (tool) line += ` · ${doing(tool)}`
  return line
}

/** `thread`: the chat whose live helpers these are, for Stop, a message and their output; absent for a finished turn's or a room's. */
export function HelperLine({ helpers, thread = null }: { helpers: readonly Helper[]; thread?: ChatThread | null }) {
  const failed = helpers.some((helper) => helper.status === 'failed')
  return (
    <FoldedRow icon={failed ? CircleX : GitBranch} danger={failed} label={summary(helpers)}>
      {helpers.map((helper) => (
        <HelperRow key={helper.id} helper={helper} thread={thread} />
      ))}
    </FoldedRow>
  )
}

function HelperRow({ helper, thread }: { helper: Helper; thread: ChatThread | null }) {
  if (helper.status === 'running') {
    // A gateway that can't stop or show a helper: what it's doing, and nothing to open.
    const controls = thread !== null && thread.controlsHelpers && helper.subagentId !== undefined
    return (
      <FoldedRow icon={CircleDashed} opens={controls} label={<RunningHelperLabel helper={helper} />} spoken={`Helper working: ${helper.goal}`}>
        {controls && <HelperDetails helper={helper} thread={thread} />}
      </FoldedRow>
    )
  }
  const took = helper.seconds !== undefined && helper.seconds >= 1 ? duration(helper.seconds) : null
  const detail = [helperState[helper.status], took].filter(Boolean).join(' · ')
  const icon = helper.status === 'done' ? CircleCheck : helper.status === 'stopped' ? CircleStop : CircleX
  return <LiveRow icon={icon} danger={helper.status === 'failed'} text={helper.goal} detail={detail} spoken={`${helper.goal}, ${detail}`} />
}

/** Seconds since `since`, each second, as the clock it is. */
function useSecondsSince(since: number | undefined): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (since === undefined) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [since])
  return since === undefined ? null : Math.max(0, (now - since) / 1000)
}

function RunningHelperLabel({ helper }: { helper: Helper }) {
  const seconds = useSecondsSince(helper.startedAt)
  return (
    <span className="flex min-w-0 flex-col gap-0.5 text-[12.5px]">
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="min-w-0 truncate text-ink">{helper.goal}</span>
        {seconds !== null && <span className="shrink-0 tabular-nums">{duration(seconds)}</span>}
        {/* Whole or not at all: on a phone a long goal left it a letter or two. */}
        {helper.model && <span className="shrink-0 max-[699.98px]:hidden">{helper.model}</span>}
      </span>
      <span className="truncate">{step(helper) ?? 'Getting started'}</span>
    </span>
  )
}

/** How often what it wrote is read again while it's open. */
const rereadEvery = 4000

/** What opens under a running helper. */
function HelperDetails({ helper, thread }: { helper: Helper; thread: ChatThread }) {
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
            <>
              <button type="submit" disabled={message.trim() === ''} aria-label={`Send to ${helper.goal}`} className="shrink-0 cursor-pointer rounded-md text-[12px] font-semibold text-ink outline-none hover:opacity-80 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-40">
                Send
              </button>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button type="button" onClick={() => thread.stopHelper(helper.id)} aria-label={`Stop ${helper.goal}`} className="shrink-0 cursor-pointer rounded-md text-[12px] font-semibold text-danger outline-none hover:opacity-80 focus-visible:ring-[3px] focus-visible:ring-ring/50">
                    Stop
                  </button>
                </TooltipTrigger>
                <TooltipContent>Stops this helper. The others and the reply go on.</TooltipContent>
              </Tooltip>
            </>
          )}
        </form>
      )}
    </div>
  )
}
