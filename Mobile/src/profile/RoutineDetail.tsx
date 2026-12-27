/** One routine: what it does, when, where its results go, running it now, changing it and its past runs. */
import { useCallback, useEffect, useState } from 'react'
import { describeError } from '@/gateway/errors'
import { skillAdvice } from '@/features/routines/RoutineDetail'
import { inlineText, nextRunWords, optionsWords, resultsWords, routineStatus, runOutcome, runWhen, scheduleWords } from '@/features/routines/routineWords'
import { useModel } from '@/model/observable'
import type { RoutineList } from '@/model/routines/RoutineList'
import { type RoutineRun, type RunStatus, runWentWrong } from '@/model/routines/run'
import type { TemplateRoutine } from '@/model/routines/template'
import { watch } from '@/model/watch/watch'
import { confirm } from '../kit/dialogs'
import { Fact, TryAgain } from '../kit/more'
import { openSheet, usePages } from '../kit/pages'
import { Busy, Group, Note, PageScroll, Row } from '../kit/rows'
import { RoutineEditor } from './RoutineEditor'
import { RunPage } from './RunPage'

const runSymbols: Record<RunStatus, string> = {
  running: 'circle.dashed',
  finished: 'checkmark.circle',
  incomplete: 'exclamationmark.circle',
  failed: 'xmark.octagon',
  didNotRun: 'exclamationmark.triangle',
  cancelled: 'stop.circle',
  missed: 'clock.badge.exclamationmark'
}

export function RoutineDetail({ list: shared, id, agentName, created, close }: { list: RoutineList; id: string; agentName: string; /** Just made from a template, to say so above it. */ created?: TemplateRoutine; close: () => void }) {
  const list = useModel(shared)
  const pages = usePages()
  const routine = list.routine(id)
  const [runs, setRuns] = useState<RoutineRun[] | null>(null)
  const [runsProblem, setRunsProblem] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const isRunning = routine !== null && list.isRunning(routine)
  const load = useCallback(async () => {
    if (!routine) return
    try {
      setRuns(await shared.runs(routine))
      setRunsProblem(null)
    } catch (error) {
      setRunsProblem(describeError(error))
    }
  }, [shared, routine])
  // Again after each run, and as one starts or ends, so it shows in Runs.
  useEffect(() => {
    void load()
  }, [load, routine?.lastRun, isRunning])
  if (!routine) {
    return (
      <PageScroll>
        <Group>
          <Note>This routine is gone.</Note>
        </Group>
      </PageScroll>
    )
  }
  const status = routineStatus(routine, false)
  const options = optionsWords(routine)
  const next = nextRunWords(routine)
  const outcome = list.outcomes.get(routine.id)
  const isStopping = list.stopping.has(routine.id)
  const remove = async () => {
    if (!(await confirm({ title: `Delete “${routine.name}”?`, message: 'It stops running, and its past runs go with it. This can’t be undone.', action: 'Delete', destructive: true }))) return
    setProblem(null)
    try {
      await list.delete(routine)
      watch('routine.deleted')
      close()
    } catch (error) {
      setProblem(`Couldn’t delete it: ${describeError(error)}`)
    }
  }
  const edit = () => openSheet({ title: 'Edit Routine', name: 'edit_routine', render: (done) => <RoutineEditor list={list} routine={routine} agentName={agentName} done={done} /> })
  const now = isStopping
    ? 'Stopping…'
    : isRunning
      ? list.features.stop
        ? 'Running now. You can close this and keep going, or Stop this run; its schedule stays.'
        : 'Running now. This can take a few minutes; you can close this and keep going.'
      : (outcome?.message ?? (!routine.isOn && !routine.isFinished ? 'It’s paused. Running it now turns it back on.' : null))
  return (
    <PageScroll>
      {created && (
        <Group>
          <Note tone="ink">Created. Look over what it does below, and use Edit to change anything.</Note>
          {created.missingSkills.map((skill) => (
            <Note key={skill.name} tone="needsYou">
              {skillAdvice(skill, agentName)}
            </Note>
          ))}
        </Group>
      )}
      <Group title={routine.name}>
        <Fact label="When">{scheduleWords(routine) + (status ? ` · ${status}` : '')}</Fact>
        {routine.prompt.trim() ? <Fact label="What to do">{routine.prompt}</Fact> : routine.worksWithoutPrompt && <Fact label="What to do">Runs a script or skills set up in Hermes.</Fact>}
        <Fact label="Results">{resultsWords(routine, list.profile, agentName)}</Fact>
        {options && <Fact label="Also">{options}</Fact>}
        {routine.lastRunBlocked ? (
          <Fact label="Last run didn’t start" tone="danger">{`${routine.lastError ? `${routine.lastError}\n` : ''}Nothing ran, so nothing was charged. Fix it in Hermes and it tries again at the next run.`}</Fact>
        ) : routine.lastRunFailed ? (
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
      </Group>
      <Group footer={now}>
        {isRunning && list.features.stop ? (
          <Row label="Stop" symbol="stop.fill" isBusy={isStopping} disabled={isStopping} onPress={() => list.stop(routine)} hint="Stops this run. The routine still runs at its next time." />
        ) : (
          <Row
            label={isRunning ? 'Running…' : 'Run Now'}
            symbol="play.fill"
            isBusy={isRunning}
            disabled={isRunning}
            onPress={() => {
              watch('routine.run_now')
              list.runNow(routine)
            }}
            hint="Runs it once now, as if it were time"
          />
        )}
        <Row label="Edit" symbol="pencil" onPress={edit} />
        <Row label="Delete…" symbol="trash" tone="danger" onPress={() => void remove()} />
        {(problem ?? list.problem) && <Note tone="danger">{problem ?? list.problem}</Note>}
      </Group>
      <Group title="Runs" footer={next}>
        {runs === null && !runsProblem && <Busy label="Loading past runs…" />}
        {runs === null && runsProblem && [<Note key="failure">{runsProblem}</Note>, <TryAgain key="again" run={load} />]}
        {runs?.length === 0 && <Note>It hasn’t run yet.</Note>}
        {runs?.map((run) => (
          <Row
            key={run.id}
            label={runOutcome(run)}
            detail={[runWhen(run), run.preview && run.status !== 'failed' ? inlineText(run.preview) : null].filter(Boolean).join('\n')}
            detailLines={3}
            symbol={runSymbols[run.status]}
            tone={runWentWrong(run) ? 'danger' : 'ink'}
            opens
            onPress={() => pages.push({ title: 'Run', name: 'run', render: () => <RunPage list={list} routine={routine} run={run} agentName={agentName} /> })}
            hint={run.isScriptOnly ? 'Shows what it printed' : 'Opens what was said in this run'}
          />
        ))}
      </Group>
    </PageScroll>
  )
}
