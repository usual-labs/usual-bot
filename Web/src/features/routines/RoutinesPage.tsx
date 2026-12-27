/**
 * Port of UsualUI/Profile/RoutinesView.swift: the Bot's routines, each one's schedule, switch and
 * last result, and New Routine. Opening one shows its detail in a sheet.
 */
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useModel } from '@/model/observable'
import { type Routine, routineTitle } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import { ProfileFailure, ProfileForm, ProfileLoading, ProfileNote, ProfileSection, RowSwitch, SectionAction } from '@/features/profile/ProfileParts'
import { RoutineDetail } from '@/features/routines/RoutineDetail'
import { NewRoutine } from '@/features/routines/NewRoutine'
import { errorLine, scheduleLine, separator } from '@/features/routines/routineWords'
import { useRoutineRefresh } from '@/features/routines/useRoutineRefresh'

/** What the routine sheet shows. */
type RoutineSheet = { kind: 'new' } | { kind: 'routine'; id: string }

export function RoutinesPage({ list: shared, agentName, online }: { list: RoutineList; agentName: string; online: boolean }) {
  const list = useModel(shared)
  const [sheet, setSheet] = useState<RoutineSheet | null>(null)
  useRoutineRefresh([shared], online)
  return (
    <ProfileForm>
      <ProfileSection
        title="Scheduled"
        action={<SectionAction label="New Routine" icon={Plus} onClick={() => setSheet({ kind: 'new' })} disabled={list.phase !== 'ready'} />}
        footer={`Or ask ${agentName} in chat, like “every Monday at 9, check our dependencies”.`}
      >
        {list.phase === 'loading' && <ProfileLoading label="Loading routines" />}
        {list.phase === 'failed' && <ProfileFailure message={list.failure ?? ''} retry={() => list.refresh()} />}
        {list.phase === 'ready' && (
          <>
            {list.routines.length === 0 && (
              <ProfileNote>No routines yet. A routine has {agentName} do something on a schedule.</ProfileNote>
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

export function RoutineRow({ routine, list, open }: { routine: Routine; list: RoutineList; open: () => void }) {
  const title = routineTitle(routine, list.profile)
  const isRunning = list.isRunning(routine)
  const line = scheduleLine(routine, isRunning)
  const error = isRunning ? null : errorLine(routine)
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5">
      {/* Its own button, so a click on the switch doesn't open the routine too. */}
      <button
        type="button"
        onClick={open}
        aria-description="Shows the routine and its runs"
        className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="text-[14px] text-ink">{title}</span>
        <span className="text-[12.5px] text-secondary-ink">
          {line.words}
          {(line.running ?? line.wentWrong) && line.words && separator}
          {line.running && <span className="text-ink">{line.running}</span>}
          {line.wentWrong && <span className="text-danger">{line.wentWrong}</span>}
        </span>
        {error && <span className="line-clamp-3 text-[12.5px] text-danger">{error}</span>}
      </button>
      <RowSwitch label={title} checked={routine.isOn} disabled={routine.isFinished} onChange={(on) => list.setOn(on, routine)} />
    </div>
  )
}
