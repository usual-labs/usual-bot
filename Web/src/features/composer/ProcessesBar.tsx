/**
 * Port of UsualUI/Thread/ProcessesBar.swift.
 *
 * Background commands the Bot left running in this chat, above the message box: one line saying
 * what runs and for how long, and on a click each command with its latest output and a Stop. When
 * the last one ends the bar goes, and the chat's line for it says how it ended. The Simple view
 * says only that the Bot works in the background, for how long, and Stop: a command reads as code,
 * and Hermes doesn't say what one is for.
 */
import { ChevronUp, LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { registerAboveComposer } from '@/features/composer/accessories'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { type BackgroundProcess, processesPlainSummary, processesSummary, processRunTime, processTail, processTitle } from '@/model/chat/backgroundProcess'
import type { ChatThread } from '@/model/chat/ChatThread'
import { useModel } from '@/model/observable'
import { cn } from '@/lib/utils'

const glass = 'bg-floating shadow-float'
const textButton =
  'shrink-0 cursor-pointer rounded-md px-1.5 py-1 text-[12px] font-semibold text-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-50'

export function ProcessesBar({ thread }: { thread: ChatThread }) {
  useModel(thread)
  const { advancedView } = useChatPreferences()
  const processes = thread.runningProcesses
  if (processes.length === 0) return null
  return advancedView ? <DetailedBar thread={thread} processes={processes} /> : <PlainBar thread={thread} processes={processes} />
}

function PlainBar({ thread, processes }: { thread: ChatThread; processes: readonly BackgroundProcess[] }) {
  const since = Math.min(...processes.map((process) => process.startedAt))
  const stopping = processes.every((process) => thread.stoppingProcesses.has(process.id))
  return (
    <section aria-label="Working in the background" className={cn('flex min-h-[34px] items-center gap-2 rounded-[17px] pr-3 pl-3.5', glass)}>
      <PulsingDot />
      <span className="min-w-0 truncate text-[12.5px] text-ink">{processesPlainSummary}</span>
      <RunTime since={since} />
      <span className="flex-1" />
      {!thread.isAttached && <span className="shrink-0 text-[12px] text-secondary-ink">Offline</span>}
      {stopping ? (
        <LoaderCircle className="size-3.5 shrink-0 animate-spin text-secondary-ink" aria-label="Stopping" />
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className={textButton}
              disabled={!thread.isAttached}
              aria-label="Stop what’s running in the background"
              onClick={() => {
                for (const process of processes) thread.stopProcess(process.id)
              }}
            >
              Stop
            </button>
          </TooltipTrigger>
          <TooltipContent>Stops what’s running in the background. The Bot is told it was stopped.</TooltipContent>
        </Tooltip>
      )}
    </section>
  )
}

function DetailedBar({ thread, processes }: { thread: ChatThread; processes: readonly BackgroundProcess[] }) {
  const [open, setOpen] = useState(false)
  const summary = processesSummary(processes) ?? ''
  const lone = processes.length === 1 ? processes[0] : null
  return (
    <section aria-label="Background commands" className={cn('flex flex-col rounded-[17px] pr-2 pl-3.5', open && 'pb-2', glass)}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={summary}
        aria-description="Shows or hides each command and what it printed last"
        onClick={() => setOpen(!open)}
        className="flex min-h-[34px] cursor-pointer items-center gap-2 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <PulsingDot />
        {lone ? (
          <>
            <span className="min-w-0 truncate font-mono text-[12.5px] text-ink">{processTitle(lone)}</span>
            <RunTime since={lone.startedAt} />
          </>
        ) : (
          <span className="min-w-0 truncate text-[12.5px] text-ink">{summary}</span>
        )}
        <span className="flex-1" />
        {!thread.isAttached && <span className="shrink-0 text-[12px] text-secondary-ink">Offline</span>}
        <ChevronUp aria-hidden="true" className={cn('size-3 shrink-0 text-secondary-ink transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="flex flex-col">
          {processes.map((process) => (
            <ProcessRow key={process.id} thread={thread} process={process} namesCommand={processes.length > 1 || process.command !== processTitle(process)} />
          ))}
        </div>
      )}
    </section>
  )
}

/** One command: what it is, how long it's run, Stop, and the last lines it printed. */
function ProcessRow({ thread, process, namesCommand }: { thread: ChatThread; process: BackgroundProcess; namesCommand: boolean }) {
  const tail = processTail(process.output)
  const stopping = thread.stoppingProcesses.has(process.id)
  const title = processTitle(process)
  return (
    <div className="flex flex-col gap-1.5 border-t border-border pt-2 pr-1.5 first:mt-0">
      <div className="flex items-center gap-2">
        {namesCommand ? (
          <>
            <span className="line-clamp-2 min-w-0 font-mono text-[12.5px] break-all text-ink select-text">{process.command}</span>
            <RunTime since={process.startedAt} />
          </>
        ) : (
          <span className="text-[12px] font-medium text-secondary-ink">Latest output</span>
        )}
        <span className="flex-1" />
        {stopping ? (
          <LoaderCircle className="size-3.5 shrink-0 animate-spin text-secondary-ink" aria-label="Stopping" />
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" className={textButton} disabled={!thread.isAttached} aria-label={`Stop ${title}`} onClick={() => thread.stopProcess(process.id)}>
                Stop
              </button>
            </TooltipTrigger>
            <TooltipContent>{thread.isAttached ? 'Stops this command. The Bot is told it was stopped.' : 'Reconnect to your gateway to stop it'}</TooltipContent>
          </Tooltip>
        )}
      </div>
      {tail ? (
        <pre aria-label={`Last output: ${tail}`} className="overflow-hidden rounded-[10px] bg-code-fill px-2.5 py-1.5 font-mono text-[11.5px] whitespace-pre-wrap text-secondary-ink select-text">
          {tail}
        </pre>
      ) : (
        <span className="text-[12px] text-secondary-ink">Nothing printed yet</span>
      )}
    </div>
  )
}

/** How long a command has run, kept current between the gateway's reads. */
function RunTime({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return <span className="shrink-0 text-[12px] whitespace-nowrap text-secondary-ink tabular-nums">· {processRunTime(Math.max(0, now - since) / 1000)}</span>
}

/** The sidebar's working dot and its ring, so the bar reads as the same thing still going on. */
function PulsingDot() {
  return (
    <span aria-hidden="true" className="flex w-4 shrink-0 justify-center">
      <span className="relative inline-block size-2">
        <span className="working-pulse bg-online" />
        <span className="absolute inset-0 rounded-full bg-online" />
      </span>
    </span>
  )
}

// After background tasks and before side questions, as Composer.swift orders them.
registerAboveComposer({
  id: 'processes',
  order: 35,
  shows: ({ thread }) => thread.runningProcesses.length > 0,
  render: ({ thread }) => <ProcessesBar thread={thread} />
})
