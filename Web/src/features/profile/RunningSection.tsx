/**
 * First on the Bot's profile while something it started in this chat still runs: that it works in the
 * background, for how long, and Stop. The chat has no bar for it, only the line under the name, and the
 * name opens this. It opens onto each command and helper, and each of those onto what it wrote.
 */
import { ChevronRight, LoaderCircle } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { PulsingDot } from '@/components/PulsingDot'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { HelperDetails } from '@/features/profile/HelperDetails'
import { ProfileSection } from '@/features/profile/ProfileParts'
import { useSecondsSince } from '@/features/shell/NameLine'
import { helperStep } from '@/features/thread/lineWords'
import { ReportPeek } from '@/features/thread/FoldedLines'
import { type BackgroundProcess, processRunTime, processTail } from '@/model/chat/backgroundProcess'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Helper } from '@/model/chat/liveActivity'
import { backgroundWords, canStop, isStopping, lastLine, processName, runningWork, type RunningWork, stopAll, stopWork } from '@/model/chat/runningWork'
import { cn } from '@/lib/utils'

export function RunningSection({ thread }: { thread: ChatThread }) {
  const work = runningWork(thread)
  return work && <Running thread={thread} work={work} />
}

function Running({ thread, work }: { thread: ChatThread; work: RunningWork }) {
  const [open, setOpen] = useState(false)
  const time = useRunTime(work.since)
  const items = [...work.processes, ...work.helpers]
  const isAlone = items.length === 1
  return (
    <ProfileSection title="Running">
      <RunningRow
        lead={<PulsingDot />}
        name={backgroundWords}
        detail={thread.isAttached || thread.isDemo ? time : 'Offline'}
        open={open}
        toggle={() => setOpen(!open)}
        stop={<Stop title={isAlone ? 'Stop' : 'Stop All'} label="Stop what’s running in the background" stopping={items.every((item) => isStopping(thread, item))} disabled={!items.some((item) => canStop(thread, item))} isOffline={!thread.isAttached} onStop={() => stopAll(thread, work)} />}
      />
      {open && work.processes.map((process) => <ProcessRow key={process.id} thread={thread} process={process} isAlone={isAlone} />)}
      {open && work.helpers.map((helper) => <HelperRow key={helper.id} thread={thread} helper={helper} isAlone={isAlone} />)}
    </ProfileSection>
  )
}

/** How long it has run, kept current; nothing when Hermes hasn't said when it began. */
function useRunTime(since: number | null | undefined): string | null {
  const seconds = useSecondsSince(since ?? null)
  return seconds === null ? null : processRunTime(seconds)
}

const joined = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ')

function ProcessRow({ thread, process, isAlone }: { thread: ChatThread; process: BackgroundProcess; isAlone: boolean }) {
  const [open, setOpen] = useState(false)
  const time = useRunTime(process.startedAt)
  const name = processName(process)
  const tail = processTail(process.output)
  return (
    <>
      <RunningRow name={name} detail={joined(time, lastLine(process))} open={open} toggle={() => setOpen(!open)} stop={!isAlone && <StopItem thread={thread} item={process} name={name} />} />
      {open && (
        <div className="flex min-w-0 flex-col gap-1.5 px-3.5 pb-3">
          <Label text="Command" />
          <ReportPeek text={process.command} style="code" />
          <Label text={tail ? 'Latest output' : 'Nothing printed yet'} />
          {tail && <ReportPeek text={tail} style="code" />}
        </div>
      )}
    </>
  )
}

function HelperRow({ thread, helper, isAlone }: { thread: ChatThread; helper: Helper; isAlone: boolean }) {
  const [open, setOpen] = useState(false)
  const time = useRunTime(helper.startedAt)
  // A gateway that can't stop or show a helper: what it's doing, and nothing to open.
  const opens = thread.controlsHelpers && helper.subagentId !== undefined
  return (
    <>
      <RunningRow name={helper.goal} detail={joined(time, helperStep(helper) ?? 'Getting started')} open={open} toggle={opens ? () => setOpen(!open) : undefined} stop={!isAlone && opens && <StopItem thread={thread} item={helper} name={helper.goal} />} />
      {open && opens && (
        <div className="min-w-0 px-3.5 pb-3">
          <HelperDetails helper={helper} thread={thread} />
        </div>
      )}
    </>
  )
}

const Label = ({ text }: { text: string }) => <span className="text-[12px] text-secondary-ink">{text}</span>

/** What runs, with its Stop beside it, not inside: a button can't hold another. */
function RunningRow({ lead, name, detail, open, toggle, stop }: { lead?: ReactNode; name: string; detail: string | null; open: boolean; toggle?: () => void; stop: ReactNode }) {
  const words = (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="truncate text-[14px] text-ink">{name}</span>
      {detail && <span className="truncate text-[12px] text-secondary-ink tabular-nums">{detail}</span>}
    </span>
  )
  return (
    <div className="flex min-h-11 items-center gap-2 px-3.5 py-2.5">
      {toggle ? (
        <button type="button" aria-expanded={open} onClick={toggle} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {lead}
          {words}
          <ChevronRight aria-hidden="true" className={cn('size-3.5 shrink-0 text-secondary-ink transition-transform', open && 'rotate-90')} />
        </button>
      ) : (
        <>
          {lead}
          {words}
        </>
      )}
      {stop}
    </div>
  )
}

function StopItem({ thread, item, name }: { thread: ChatThread; item: BackgroundProcess | Helper; name: string }) {
  return <Stop title="Stop" label={`Stop ${name}`} stopping={isStopping(thread, item)} disabled={!canStop(thread, item)} isOffline={!thread.isAttached} onStop={() => stopWork(thread, item)} />
}

function Stop({ title, label, stopping, disabled, isOffline, onStop }: { title: string; label: string; stopping: boolean; disabled: boolean; isOffline: boolean; onStop: () => void }) {
  if (stopping) return <LoaderCircle className="size-4 shrink-0 animate-spin text-secondary-ink" role="status" aria-label="Stopping" />
  const why = !disabled ? 'Stops it, and tells the Bot.' : isOffline ? 'Reconnect to stop it' : 'Hermes can’t stop it from here'
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-description={why}
          aria-disabled={disabled}
          onClick={() => !disabled && onStop()}
          className="shrink-0 cursor-pointer rounded-md px-1.5 py-1 text-[13.5px] font-medium text-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:cursor-default aria-disabled:opacity-50"
        >
          {title}
        </button>
      </TooltipTrigger>
      {disabled && <TooltipContent>{why}</TooltipContent>}
    </Tooltip>
  )
}
