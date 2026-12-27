/** The trial under way: how long, what's measured so far, a mark for a moment, and how it ends. */
import { useEffect, useId, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { duration } from '@/features/trials/results'
import { measuredWords, type Trial, type TrialRun, type Verdict } from '@/model/watch/trials'

export function RunningTrial({ trial, run, mark, end }: { trial: Trial; run: TrialRun; mark: () => void; end: (verdict: Verdict | null, note: string) => void }) {
  const [now, setNow] = useState(() => Date.now())
  const [ending, setEnding] = useState(false)
  const [note, setNote] = useState('')
  const noteId = useId()
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(tick)
  }, [])
  useEffect(() => {
    if (ending) box.current?.focus()
  }, [ending])
  const measured = measuredWords(run.measures)
  return (
    <section aria-label={`Running: ${trial.title}`} className="flex flex-col gap-3 rounded-card border border-border bg-pane p-4">
      <div className="flex items-baseline gap-3">
        <h2 className="min-w-0 flex-1 text-[15px] font-semibold text-ink">
          Running: {trial.number}. {trial.title}
        </h2>
        <span className="text-[13px] text-secondary-ink tabular-nums" aria-label={`Running for ${duration(now - run.started)}`}>
          {duration(now - run.started)}
        </span>
      </div>
      {measured.length > 0 ? (
        <ul className="flex flex-col gap-0.5 text-[13px] text-ink tabular-nums" aria-label="Measured so far">
          {measured.map((words) => (
            <li key={words}>{words}</li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-secondary-ink">Nothing measured yet. It fills in as you use the app.</p>
      )}
      {ending ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={noteId} className="text-[13px] text-ink">
            What stood out? (optional)
          </label>
          <Textarea ref={box} id={noteId} value={note} rows={3} maxLength={2000} onChange={(event) => setNote(event.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => end('right', note)}>
              Felt Right
            </Button>
            <Button size="sm" variant="outline" onClick={() => end('wrong', note)}>
              Felt Wrong
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEnding(false)}>
              Keep Going
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setEnding(true)}>
            Done
          </Button>
          <Button size="sm" variant="outline" onClick={() => (mark(), announce('Moment marked'))}>
            Mark This Moment
          </Button>
          <span className="text-[12px] text-secondary-ink">⌃⌥⌘M in any app</span>
        </div>
      )}
    </section>
  )
}
