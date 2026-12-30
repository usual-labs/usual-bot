/** The calendar where seven columns don't fit: what runs often, then each day's runs in time order. */
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { ProfileNote, ProfileSection } from '@/features/profile/ProfileParts'
import { dayTitle, runName, runWords } from '@/features/routines/calendarWords'
import { scheduleLine } from '@/features/routines/routineWords'
import { cn } from '@/lib/utils'
import { type BotRoutine, dayParts, type RoutineCalendar } from '@/model/routines/calendar'
import { routineTitle } from '@/model/routines/routine'

export function RoutineDays({ calendar, now, open }: { calendar: RoutineCalendar; now: number; open: (item: BotRoutine) => void }) {
  return (
    <div className="flex flex-col gap-5">
      {calendar.allDay.length > 0 && (
        <ProfileSection title="All day">
          {calendar.allDay.map((item) => {
            const line = scheduleLine(item.routine, item.group.list.isRunning(item.routine))
            return (
              <DayRow
                key={`${item.group.contact.id} ${item.routine.id}`}
                item={item}
                when={[line.words, line.running ?? line.wentWrong].filter(Boolean).join(' · ')}
                isWrong={line.wentWrong !== undefined}
                open={() => open(item)}
              />
            )
          })}
        </ProfileSection>
      )}
      {calendar.days.map((day) => {
        const runs = dayParts.flatMap((part) => day.parts[part])
        return (
          <ProfileSection key={day.start} title={dayTitle(day.start, now)}>
            {runs.length === 0 && <ProfileNote>{calendar.allDay.length > 0 ? 'Nothing else runs.' : 'Nothing runs.'}</ProfileNote>}
            {runs.map((run) => (
              <DayRow key={`${run.group.contact.id} ${run.routine.id} ${run.state} ${run.at}`} item={run} when={runWords(run)} name={runName(run)} isWrong={run.wentWrong} isDone={run.state === 'done'} open={() => open(run)} />
            ))}
          </ProfileSection>
        )
      })}
    </div>
  )
}

function DayRow({ item: { group, routine }, when, name, isWrong, isDone = false, open }: { item: BotRoutine; when: string; name?: string; isWrong: boolean; isDone?: boolean; open: () => void }) {
  return (
    <button
      type="button"
      onClick={open}
      aria-label={name}
      aria-description="Shows the routine"
      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
    >
      <AgentAvatar contact={{ ...group.contact, activity: 'idle' }} size={24} showsStatus={false} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn('line-clamp-2 text-[14px]', isDone ? 'text-secondary-ink' : 'text-ink')}>{routineTitle(routine, group.list.profile)}</span>
        <span className={cn('text-[12.5px]', isWrong ? 'text-danger' : 'text-secondary-ink')}>
          {group.contact.name} · {when}
        </span>
      </span>
    </button>
  )
}
