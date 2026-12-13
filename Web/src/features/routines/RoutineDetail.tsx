/**
 * Port of UsualUI/Profile/RoutineDetail.swift and RoutineRunView.swift: one routine, what it
 * does, when, where results go, Run Now, Edit, Delete and its past runs. Editing and an opened run
 * replace this page in the same sheet, with a way back.
 */
import { Check, ChevronRight, LoaderCircle, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Streamdown } from 'streamdown'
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
import { deliveryOf, deliveryPlaces, type Routine } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import { type RoutineRun, type RunMessage, runStatusWords } from '@/model/routines/run'
import { plainWords } from '@/model/routines/schedule'
import type { MissingSkill, TemplateRoutine } from '@/model/routines/template'
import { Fact, dateAndTime } from '@/features/profile/ProfileParts'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'
import { RoutineEditor } from '@/features/routines/RoutineEditor'
import { routineStatus } from '@/features/routines/RoutinesPage'

type Page = { kind: 'overview' } | { kind: 'editing' } | { kind: 'run'; run: RoutineRun }

export function RoutineDetail({
  list: shared,
  id,
  agentName,
  created,
  close
}: {
  list: RoutineList
  id: string
  agentName: string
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
  return <Overview list={list} routine={routine} agentName={agentName} created={created} close={close} openRun={(run) => setPage({ kind: 'run', run })} edit={() => setPage({ kind: 'editing' })} />
}

function Overview({
  list,
  routine,
  agentName,
  created,
  close,
  openRun,
  edit
}: {
  list: RoutineList
  routine: Routine
  agentName: string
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
  // Again after each run, so a finished one shows.
  useEffect(() => {
    void loadRuns()
  }, [loadRuns, routine.lastRun])
  const isRunning = list.running.has(routine.id)
  const outcome = list.outcomes.get(routine.id)
  const status = routineStatus(routine, false)
  const prompt = routine.prompt.trim()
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
    <SheetForm title={routine.name} action={{ title: 'Done', perform: close }}>
      {created && <CreatedFromTemplate made={created} agentName={agentName} />}
      <SheetSection>
        <div className="flex flex-col gap-3">
          <Fact label="When">{plainWords(routine.schedule) + (status ? ` · ${status}` : '')}</Fact>
          {prompt ? <Fact label="What to do">{routine.prompt}</Fact> : routine.worksWithoutPrompt && <Fact label="What to do">Runs a script or skills set up in Hermes.</Fact>}
          <Fact label="Results">{resultsWords(routine, list.profile, agentName)}</Fact>
          {routine.lastRunFailed ? (
            <Fact label="Last run failed" tone="danger">
              {routine.lastError ?? ''}
            </Fact>
          ) : (
            routine.deliveryError && (
              <Fact label="The last run worked, but its result wasn’t posted" tone="danger">
                {routine.deliveryError}
              </Fact>
            )
          )}
        </div>
      </SheetSection>
      <SheetSection>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={isRunning} onClick={() => list.runNow(routine)} aria-description="Runs it once now, as if it were time">
            {isRunning ? 'Running…' : 'Run Now'}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={edit}>
            Edit
          </Button>
          <Button type="button" size="sm" variant="outline" className="text-danger" onClick={() => setConfirmingDelete(true)}>
            Delete…
          </Button>
        </div>
        <div aria-live="polite" className="text-[12.5px]">
          {isRunning ? (
            <p className="flex items-center gap-2 text-secondary-ink">
              <LoaderCircle className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
              Running now. This can take a few minutes; you can close this and keep going.
            </p>
          ) : outcome ? (
            <p className={outcome.succeeded ? 'text-secondary-ink' : 'text-danger'}>{outcome.message}</p>
          ) : (
            !routine.isOn && !routine.isFinished && <p className="text-secondary-ink">It’s paused. Running it now turns it back on.</p>
          )}
          {deleteProblem && (
            <p className="text-danger" role="alert">
              {deleteProblem}
            </p>
          )}
        </div>
      </SheetSection>
      <SheetSection title="Past Runs">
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
              <button
                key={run.id}
                type="button"
                onClick={() => openRun(run)}
                className="flex w-full cursor-pointer items-baseline gap-2.5 px-3 py-2 text-left outline-none hover:bg-selection focus-visible:bg-selection"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-[14px] text-ink">{dateAndTime(run.started)}</span>
                  {run.preview && <span className="line-clamp-2 text-[12.5px] text-secondary-ink">{inlineText(run.preview)}</span>}
                </span>
                <span className={`text-[12.5px] font-medium ${run.status === 'failed' ? 'text-danger' : 'text-secondary-ink'}`}>{runStatusWords(run.status)}</span>
                <ChevronRight className="size-3 self-center text-secondary-ink" aria-hidden="true" />
              </button>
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

/** Where a routine's results go, in words. Shared with the editor. */
export function resultsWords(routine: Routine, profile: string, agentName: string): string {
  const delivery = deliveryOf(routine.deliver, profile)
  if (delivery.kind === 'thisChat') return `Posted in this chat, where ${agentName} reads it and replies.`
  if (delivery.kind === 'pastRunsOnly') return 'Kept in past runs only.'
  if (delivery.kind === 'inbox') return 'Filed in the Inbox, under Routines.'
  return `Sent to ${deliveryPlaces(delivery.raw, profile)}.`
}

/** A preview's inline markdown (bold, code) without its marks. */
export function inlineText(markdown: string): string {
  return markdown.replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/`([^`]+)`/g, '$1')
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
    ? `It uses the “${skill.name}” skill, which is turned off for ${agentName}. Turn it on under Skills, or it runs without it.`
    : `It uses the “${skill.name}” skill, which ${agentName} doesn’t have. Add it in Hermes, or it runs without it.`
}

/** One past run, read-only: the conversation of a Bot's run, or what a script-only run printed, which the gateway sends only the start of. */
function RunPage({ list, routine, run, agentName, back }: { list: RoutineList; routine: Routine; run: RoutineRun; agentName: string; back: () => void }) {
  const [messages, setMessages] = useState<RunMessage[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const load = useCallback(async () => {
    if (run.isScriptOnly) return
    try {
      setMessages(await list.transcript(run))
      setProblem(null)
    } catch (error) {
      setProblem(`Couldn’t open this run: ${describeError(error)}`)
    }
  }, [list, run])
  useEffect(() => {
    void load()
  }, [load])
  return (
    // A transcript, not a form: only Back, as on the Mac.
    <SheetForm title={routine.name} back={{ label: `Back to ${routine.name}`, perform: back }}>
      <p className={`text-[12.5px] ${run.status === 'failed' ? 'text-danger' : 'text-secondary-ink'}`}>
        {dateAndTime(run.started)} · {runStatusWords(run.status)}
      </p>
      {run.isScriptOnly ? (
        <>
          {run.preview && <Bubble role="assistant" text={run.preview} />}
          <p className="text-[12.5px] text-secondary-ink">A script ran for this one. The gateway sends only the start of what it printed.</p>
        </>
      ) : messages ? (
        <div className="flex flex-col gap-2.5">
          {messages.length === 0 && (
            <p className="text-[13.5px] text-secondary-ink">{run.status === 'running' ? 'It’s still running. Nothing has been said yet.' : 'Nothing was said in this run.'}</p>
          )}
          {messages.map((message, index) => (
            <Bubble key={index} role={message.role} text={message.text ?? ''} toolName={message.toolName} agentName={agentName} />
          ))}
        </div>
      ) : problem ? (
        <div className="flex flex-col items-start gap-2 text-[13px] text-secondary-ink">
          <p>{problem}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
            Try Again
          </Button>
        </div>
      ) : (
        <div className="flex justify-center py-5" role="status" aria-label="Loading the run">
          <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
        </div>
      )}
    </SheetForm>
  )
}

/** Markdown in a bubble, styled as the file viewer's. */
const markdown =
  '[&_a]:text-new-line [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-secondary-ink [&_code]:rounded [&_code]:bg-code-fill [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.9em] [&_h1]:my-2 [&_h1]:text-[1.25em] [&_h1]:font-semibold [&_h2]:my-2 [&_h2]:text-[1.15em] [&_h2]:font-semibold [&_h3]:my-1.5 [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul]:list-disc [&_ul]:pl-5'

/**
 * A message of a run, in the chat's bubbles: the routine's prompt on the right, the Bot's words on
 * the left in Markdown (the Mac's `MarkdownView`), a tool as a line.
 */
function Bubble({ role, text, toolName, agentName }: { role: string; text: string; toolName?: string; agentName?: string }) {
  if (role === 'tool') return <p className="px-1 text-[12px] text-secondary-ink">Used {toolName ?? 'a tool'}</p>
  if (!text.trim()) return null
  const mine = role === 'user'
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`message-text max-w-[85%] min-w-0 rounded-bubble px-3.5 py-2 break-words select-text ${mine ? 'bg-user-bubble whitespace-pre-wrap text-user-bubble-ink' : `bg-bubble text-ink ${markdown}`}`}
      >
        <span className="sr-only">{mine ? 'The routine’s instructions: ' : `${agentName ?? 'The Bot'}: `}</span>
        {mine ? text : <Streamdown mode="static">{text}</Streamdown>}
      </div>
    </div>
  )
}
