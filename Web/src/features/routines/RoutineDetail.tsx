/**
 * One routine, what it does, when, where results go, Run Now or Stop, Edit, Delete and its runs. Editing
 * and an opened run replace this page in the same sheet, with a way back.
 */
import { Check, Clock, LoaderCircle, Square, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { describeError } from '@/gateway/errors'
import { useModel } from '@/model/observable'
import type { Routine } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import type { RoutineRun } from '@/model/routines/run'
import type { MissingSkill, TemplateRoutine } from '@/model/routines/template'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import type { Contact } from '@/model/contact'
import { Fact, RowSwitch } from '@/features/profile/ProfileParts'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'
import { RoutineEditor } from '@/features/routines/RoutineEditor'
import { nextRunWords, optionsWords, resultsWords, routineStatus, scheduleWords, separator } from '@/features/routines/routineWords'
import { RunPage } from '@/features/routines/RunPage'
import { RunRow } from '@/features/routines/RunRow'

type Page = { kind: 'overview' } | { kind: 'editing' } | { kind: 'run'; run: RoutineRun }

export function RoutineDetail({
  list: shared,
  id,
  agentName,
  contact,
  created,
  close
}: {
  list: RoutineList
  id: string
  agentName: string
  /** From the calendar (Labs), which has no switch of its own: its Bot's picture and a switch go beside the name. */
  contact?: Contact
  /** Just made from a template, to say so above it. */
  created?: TemplateRoutine
  close: () => void
}) {
  const list = useModel(shared)
  const [page, setPage] = useState<Page>({ kind: 'overview' })
  const routine = list.routine(id)
  if (!routine) {
    // Deleted here or somewhere else while open.
    return (
      <SheetForm title="Routine" action={{ title: 'Close', perform: close }}>
        <p className="py-6 text-center text-secondary-ink">This routine is gone.</p>
      </SheetForm>
    )
  }
  if (page.kind === 'editing') return <RoutineEditor list={list} routine={routine} agentName={agentName} done={() => setPage({ kind: 'overview' })} />
  if (page.kind === 'run') return <RunPage list={list} routine={routine} run={page.run} agentName={agentName} back={() => setPage({ kind: 'overview' })} />
  return <Overview list={list} routine={routine} agentName={agentName} contact={contact} created={created} close={close} openRun={(run) => setPage({ kind: 'run', run })} edit={() => setPage({ kind: 'editing' })} />
}

function Overview({
  list,
  routine,
  agentName,
  contact,
  created,
  close,
  openRun,
  edit
}: {
  list: RoutineList
  routine: Routine
  agentName: string
  contact?: Contact
  created?: TemplateRoutine
  close: () => void
  openRun: (run: RoutineRun) => void
  edit: () => void
}) {
  const [runs, setRuns] = useState<RoutineRun[] | null>(null)
  const [runsProblem, setRunsProblem] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deleteProblem, setDeleteProblem] = useState<string | null>(null)
  const loadRuns = useCallback(async () => {
    try {
      setRuns(await list.runs(routine))
      setRunsProblem(null)
    } catch (error) {
      setRunsProblem(describeError(error))
    }
  }, [list, routine])
  const isRunning = list.isRunning(routine)
  // Again after each run, and as one starts or ends, so it shows in Runs.
  useEffect(() => {
    void loadRuns()
  }, [loadRuns, routine.lastRun, isRunning])
  const outcome = list.outcomes.get(routine.id)
  const status = routineStatus(routine)
  const prompt = routine.prompt.trim()
  const options = optionsWords(routine)
  const next = nextRunWords(routine)
  const remove = async () => {
    setDeleteProblem(null)
    try {
      await list.delete(routine)
      close()
    } catch (error) {
      setDeleteProblem(`Couldn’t delete it: ${describeError(error)}`)
    }
  }
  return (
    <SheetForm
      title={routine.name}
      action={{ title: 'Done', perform: close }}
      leading={contact && <AgentAvatar contact={{ ...contact, activity: 'idle' }} size={24} showsStatus={false} />}
      accessory={contact && !routine.isFinished && <RowSwitch label="On" checked={routine.isOn} onChange={(on) => list.setOn(on, routine)} />}
    >
      {created && <CreatedFromTemplate made={created} agentName={agentName} />}
      <SheetSection>
        <div className="flex flex-col gap-3">
          <Fact label="When">{scheduleWords(routine) + (status ? separator + status : '')}</Fact>
          {prompt ? <Fact label="What to do">{routine.prompt}</Fact> : routine.worksWithoutPrompt && <Fact label="What to do">Runs a script or skills set up in Hermes.</Fact>}
          <Fact label="Results">{resultsWords(routine, list.profile, agentName)}</Fact>
          {options && <Fact label="Also">{options}</Fact>}
          {routine.lastRunBlocked ? (
            <Fact label="Last run didn’t start" tone="danger">
              {routine.lastError && (
                <>
                  {routine.lastError}
                  <br />
                </>
              )}
              <span className="text-[12.5px]">Nothing was charged. Fix it in Hermes; it tries again next run.</span>
            </Fact>
          ) : routine.lastRunFailed ? (
            <Fact label="Last run failed" tone="danger">
              {routine.lastError ?? ''}
            </Fact>
          ) : (
            routine.deliveryError && (
              <Fact label="Last result wasn’t posted" tone="danger">
                {routine.deliveryError}
              </Fact>
            )
          )}
        </div>
      </SheetSection>
      <SheetSection>
        <div className="flex flex-wrap gap-2">
          {isRunning && list.features.stop ? (
            <Button
              type="button"
              size="sm"
              disabled={list.stopping.has(routine.id)}
              onClick={() => list.stop(routine)}
              aria-description="Stops this run only. The next one still runs."
            >
              <Square className="fill-current" aria-hidden="true" />
              Stop
            </Button>
          ) : (
            <Button type="button" size="sm" disabled={isRunning} onClick={() => list.runNow(routine)} aria-description="Runs it once now, as if it were time">
              {isRunning ? 'Running…' : 'Run Now'}
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={edit}>
            Edit
          </Button>
          <Button type="button" size="sm" variant="outline" className="text-danger" onClick={() => setConfirmingDelete(true)}>
            Delete
          </Button>
        </div>
        <div aria-live="polite" className="text-[12.5px]">
          {list.stopping.has(routine.id) ? (
            <p className="flex items-center gap-2 text-secondary-ink">
              <LoaderCircle className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
              Stopping…
            </p>
          ) : isRunning ? (
            <p className="flex items-center gap-2 text-secondary-ink">
              <LoaderCircle className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
              {list.features.stop
                ? 'Running now. You can close this.'
                : 'Running now. It can take a few minutes; you can close this.'}
            </p>
          ) : outcome ? (
            <p className={outcome.succeeded ? 'text-secondary-ink' : 'text-danger'}>{outcome.message}</p>
          ) : (
            !routine.isOn && !routine.isFinished && <p className="text-secondary-ink">It’s paused. Running it now turns it back on.</p>
          )}
          {contact && list.problem && (
            <p className="text-danger" role="alert">
              {list.problem}
            </p>
          )}
          {deleteProblem && (
            <p className="text-danger" role="alert">
              {deleteProblem}
            </p>
          )}
        </div>
      </SheetSection>
      <SheetSection title="Runs">
        {next && (
          <p className="flex items-center gap-2 text-[13.5px] text-secondary-ink">
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            {next}
          </p>
        )}
        {runs === null && !runsProblem && (
          <div className="flex justify-center py-2" role="status" aria-label="Loading past runs">
            <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
          </div>
        )}
        {runs === null && runsProblem && (
          <div className="flex flex-col items-start gap-2 text-[13px] text-secondary-ink">
            <p>{runsProblem}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void loadRuns()}>
              Try Again
            </Button>
          </div>
        )}
        {runs?.length === 0 && <p className="text-[13.5px] text-secondary-ink">It hasn’t run yet.</p>}
        {runs && runs.length > 0 && (
          <div className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
            {runs.map((run) => (
              <RunRow key={run.id} run={run} open={() => openRun(run)} />
            ))}
          </div>
        )}
      </SheetSection>
      <AlertDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <AlertDialogContent className="bg-floating">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{routine.name}”?</AlertDialogTitle>
            <AlertDialogDescription>It stops running, and its past runs go with it. This can’t be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-on-color hover:bg-danger/90" onClick={() => void remove()}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SheetForm>
  )
}

/** Above a routine just made from a template: that it's made, to look it over, and any skill it uses that the Bot can't load. */
export function CreatedFromTemplate({ made, agentName }: { made: TemplateRoutine; agentName: string }) {
  return (
    <div className="flex flex-col gap-2 text-[13px]">
      <p className="flex items-start gap-2 text-ink">
        <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        Created. Look over what it does below, and use Edit to change anything.
      </p>
      {made.missingSkills.map((skill) => (
        <p key={skill.name} className="flex items-start gap-2 rounded-[10px] bg-needs-you-fill p-2.5 text-needs-you-ink">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {skillAdvice(skill, agentName)}
        </p>
      ))}
    </div>
  )
}

/** Hermes skips a skill it can't load and runs without it, so say that and how to fix it. */
export function skillAdvice(skill: MissingSkill, agentName: string): string {
  return skill.isOff
    ? `Needs the “${skill.name}” skill, which is off for ${agentName}. Turn it on in Skills, or it runs without it.`
    : `Needs the “${skill.name}” skill, which ${agentName} doesn’t have. Add it in Hermes, or it runs without it.`
}
