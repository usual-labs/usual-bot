/**
 * Port of UsualUI/Profile/RoutineRunRow.swift's `RunRow`: one past run in a routine's Runs, how it
 * went in a sentence, when, and how long it took. A run that went wrong is red, with its sign, so it
 * stands out in a long list. Opens its transcript.
 */
import { ChevronRight, CircleAlert, CircleCheck, CircleDashed, CircleStop, ClockAlert, type LucideIcon, OctagonX, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { type RoutineRun, type RunStatus, runWentWrong } from '@/model/routines/run'
import { inlineText, runOutcome, runWhen } from '@/features/routines/routineWords'

const icons: Record<RunStatus, LucideIcon> = {
  running: CircleDashed,
  finished: CircleCheck,
  incomplete: CircleAlert,
  failed: OctagonX,
  didNotRun: TriangleAlert,
  cancelled: CircleStop,
  missed: ClockAlert
}

export function RunRow({ run, open }: { run: RoutineRun; open: () => void }) {
  const Icon = icons[run.status]
  const wrong = runWentWrong(run)
  return (
    <button
      type="button"
      onClick={open}
      aria-description={run.isScriptOnly ? 'Shows what it printed' : 'Opens what was said in this run'}
      className="flex w-full cursor-pointer items-start gap-2.5 px-3 py-2 text-left outline-none hover:bg-selection focus-visible:bg-selection"
    >
      <Icon className={cn('mt-0.5 size-3.5 shrink-0', wrong ? 'text-danger' : 'text-secondary-ink')} aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn('line-clamp-3 text-[14px]', wrong ? 'font-medium text-danger' : 'text-ink')}>{runOutcome(run)}</span>
        <span className="text-[12.5px] text-secondary-ink">{runWhen(run)}</span>
        {run.preview && run.status !== 'failed' && <span className="line-clamp-2 text-[12.5px] text-secondary-ink">{inlineText(run.preview)}</span>}
      </span>
      <ChevronRight className="size-3 self-center text-secondary-ink" aria-hidden="true" />
    </button>
  )
}
