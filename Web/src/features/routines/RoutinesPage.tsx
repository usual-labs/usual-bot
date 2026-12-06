/**
 * Port of UsualUI/Profile/RoutinesView.swift: the Bot's routines, each one's schedule, switch and
 * last result, and New Routine. Opening one shows its detail in a sheet.
 */
import { Plus } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { useModel } from '@/model/observable'
import { type Routine, routineTitle } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import { plainWords } from '@/model/routines/schedule'
import { ProfileFailure, ProfileForm, ProfileLoading, ProfileNote, ProfileSection, RowSwitch, SectionAction, relativeTime } from '@/features/profile/ProfileParts'
import { RoutineDetail } from '@/features/routines/RoutineDetail'
import { NewRoutine } from '@/features/routines/NewRoutine'

/** What the routine sheet shows. */
type RoutineSheet = { kind: 'new' } | { kind: 'routine'; id: string }

export function RoutinesPage({ list: shared, agentName, online }: { list: RoutineList; agentName: string; online: boolean }) {
  const list = useModel(shared)
  const [sheet, setSheet] = useState<RoutineSheet | null>(null)
  // Next-run times move on, and jobs can change from chat: keep the list fresh while it shows.
  useEffect(() => {
    if (!online) return
    let stopped = false
    const load = async () => {
      await list.refresh()
      // Ready before New Routine opens, so a gateway without templates goes straight to the blank form.
      if (!stopped && list.phase === 'ready') await list.loadTemplates()
    }
    void load()
    const timer = setInterval(() => void load(), 30_000)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [list, online])
  return (
    <ProfileForm>
      <ProfileSection
        title="Scheduled"
        action={<SectionAction label="New Routine" icon={Plus} onClick={() => setSheet({ kind: 'new' })} disabled={list.phase !== 'ready'} />}
        footer={`You can also ask ${agentName} in chat, like “every Monday at 9, check our dependencies”.`}
      >
        {list.phase === 'loading' && <ProfileLoading label="Loading routines" />}
        {list.phase === 'failed' && <ProfileFailure message={list.failure ?? ''} retry={() => list.refresh()} />}
        {list.phase === 'ready' && (
          <>
            {list.routines.length === 0 && (
              <ProfileNote>No routines yet. A routine has {agentName} do something on a schedule, like every weekday at 9.</ProfileNote>
            )}
            {list.routines.map((routine) => (
              <RoutineRow key={routine.id} routine={routine} list={list} open={() => setSheet({ kind: 'routine', id: routine.id })} />
            ))}
            {list.problem && <ProfileNote tone="danger">{list.problem}</ProfileNote>}
          </>
        )}
      </ProfileSection>
      {sheet?.kind === 'new' && <NewRoutine list={list} agentName={agentName} done={() => setSheet(null)} />}
      {sheet?.kind === 'routine' && <RoutineDetail list={list} id={sheet.id} agentName={agentName} close={() => setSheet(null)} />}
    </ProfileForm>
  )
}

function RoutineRow({ routine, list, open }: { routine: Routine; list: RoutineList; open: () => void }) {
  const title = routineTitle(routine, list.profile)
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5">
      {/* Its own button, so a click on the switch doesn't open the routine too. */}
      <button
        type="button"
        onClick={open}
        aria-description="Shows the routine, its past runs and what you can change"
        className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="line-clamp-2 text-[14px] text-ink">{title}</span>
        <span className="line-clamp-3 text-[12.5px]">{statusLine(routine, list.running.has(routine.id))}</span>
      </button>
      <RowSwitch label={title} checked={routine.isOn} disabled={routine.isFinished} onChange={(on) => list.setOn(on, routine)} />
    </div>
  )
}

/** "Weekdays at 8:00 AM · next tomorrow", with a failed last run in red and its reason after. */
export function statusLine(routine: Routine, isRunning: boolean, now = Date.now()): ReactNode {
  const schedule = <span className="text-secondary-ink">{plainWords(routine.schedule)}</span>
  const dot = <span className="text-secondary-ink"> · </span>
  if (isRunning)
    return (
      <>
        {schedule}
        {dot}
        <span className="text-ink">Running now…</span>
      </>
    )
  const status = routineStatus(routine, true, now)
  if (!status) return schedule
  const styled = <span className={routine.lastRunFailed ? 'text-danger' : 'text-secondary-ink'}>{status}</span>
  if (!routine.schedule) return styled
  return (
    <>
      {schedule}
      {dot}
      {styled}
    </>
  )
}

/** `failure`: whether a failed last run is part of it, as in the list. The detail says it apart. */
export function routineStatus(routine: Routine, failure = true, now = Date.now()): string {
  if (routine.isFinished) return 'Finished'
  if (!routine.isOn) return 'Paused'
  const next = routine.nextRun === undefined ? null : `next ${relativeTime(routine.nextRun, now, false)}`
  if (failure && routine.lastRunFailed) {
    const failed = routine.lastError ? `Last run failed: ${routine.lastError}` : 'Last run failed'
    return [failed, next].filter(Boolean).join(' · ')
  }
  if (failure && routine.deliveryError) return ['Last result wasn’t posted', next].filter(Boolean).join(' · ')
  return next ?? ''
}
