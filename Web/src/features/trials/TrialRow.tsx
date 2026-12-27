/** One trial: its steps, what counts as passed, how it went last time, and what it needs switched on. */
import { ChevronRight } from 'lucide-react'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { MoveParts, TalkParts, UpdateParts } from '@/features/trials/TrialParts'
import { ExtrasParts } from '@/features/trials/ExtrasParts'
import { duration, verdictWords } from '@/features/trials/results'
import { cn } from '@/lib/utils'
import { measuredWords, type Trial, type TrialRun } from '@/model/watch/trials'
import type { DesktopTrials } from '@shared/desktopTrials'

export function TrialRow({ bridge, trial, last, isRunning, start }: { bridge: DesktopTrials; trial: Trial; last: TrialRun | null; isRunning: boolean; start: (() => void) | null }) {
  const [open, setOpen] = useState(false)
  const details = useId()
  const shown = open || isRunning
  return (
    <li className="rounded-card border border-border">
      <div className="flex items-center gap-2 p-2 pr-3">
        <h2 className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={shown}
            aria-controls={details}
            onClick={() => setOpen(!shown)}
            className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-1.5 text-left outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <ChevronRight aria-hidden="true" className={cn('size-4 shrink-0 text-secondary-ink transition-transform', shown && 'rotate-90')} />
            <span className="w-5 shrink-0 text-[14px] text-secondary-ink tabular-nums">{trial.number}</span>
            <span className="min-w-0 flex-1 text-[14px] font-medium text-ink">{trial.title}</span>
            <span className={cn('shrink-0 text-[12px]', last?.verdict === 'wrong' ? 'text-danger' : 'text-secondary-ink')}>{isRunning ? 'Running' : last ? verdictWords(last) : 'Not run yet'}</span>
          </button>
        </h2>
        <Button size="sm" variant="outline" disabled={start === null} onClick={() => (setOpen(true), start?.())} aria-label={`Start trial ${trial.number}, ${trial.title}`}>
          Start
        </Button>
      </div>
      {shown && (
        <div id={details} className="flex flex-col gap-3 px-4 pt-1 pb-4 text-[13px] leading-snug text-ink">
          <ol className="flex list-decimal flex-col gap-1.5 pl-5 marker:text-secondary-ink">
            {trial.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p>
            <span className="font-medium">Passed when: </span>
            {trial.passes}
          </p>
          {trial.waitsFor && (
            <p className="text-secondary-ink">
              <span className="font-medium text-ink">Still waits: </span>
              {trial.waitsFor}
            </p>
          )}
          {trial.id === 'capture' && <TalkParts bridge={bridge} />}
          {trial.id === 'extras' && <ExtrasParts bridge={bridge} />}
          {trial.id === 'updates' && <UpdateParts bridge={bridge} />}
          {trial.id === 'move' && <MoveParts />}
          {last && (
            <div className="border-t border-border pt-3 text-secondary-ink">
              <p>
                Last time: {verdictWords(last).toLowerCase()}, after {duration((last.ended ?? last.started) - last.started)}
              </p>
              {measuredWords(last.measures).map((words) => (
                <p key={words}>{words}</p>
              ))}
              {last.note && <p className="whitespace-pre-wrap select-text">“{last.note}”</p>}
            </div>
          )}
        </div>
      )}
    </li>
  )
}
