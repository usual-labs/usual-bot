/**
 * Port of RoutineWeekView in UsualUI/Routines/AllRoutinesView.swift: the coming seven days, each
 * with the routines that run on it and when, every Bot's merged in time order.
 */
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { groupWeek, type GroupWeekEntry, type RoutineGroup } from '@/model/routines/groups'
import { routineTitle } from '@/model/routines/routine'
import { ProfileNote, ProfileSection } from '@/features/profile/ProfileParts'
import { isDesktop } from '@/lib/desktop'

export function RoutineWeekView({ groups, open, now = Date.now() }: { groups: RoutineGroup[]; open: (group: RoutineGroup, routineId: string) => void; now?: number }) {
  const days = groupWeek(groups, now)
  return (
    <>
      {days.map((day) => (
        <ProfileSection key={day.start} title={dayTitle(day.start, now)}>
          {day.entries.length === 0 && <ProfileNote>Nothing runs.</ProfileNote>}
          {day.entries.map((entry) => (
            <WeekRow key={`${entry.group.contact.id} ${entry.routine.id}`} entry={entry} open={() => open(entry.group, entry.routine.id)} />
          ))}
        </ProfileSection>
      ))}
      <p className="px-1 text-[12.5px] text-secondary-ink">Paused routines aren’t shown. Times are {isDesktop ? 'this Mac’s' : 'this browser’s'}.</p>
    </>
  )
}

function WeekRow({ entry, open }: { entry: GroupWeekEntry; open: () => void }) {
  const { group, routine } = entry
  const wentWrong = routine.lastRunFailed || routine.lastRunBlocked
  return (
    <button
      type="button"
      onClick={open}
      aria-description="Shows the routine"
      className="flex w-full cursor-pointer items-baseline gap-2.5 px-3.5 py-2.5 text-left outline-none hover:bg-selection/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
    >
      <span className="min-w-[72px] text-[13px] font-medium text-ink tabular-nums">{times(entry)}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="line-clamp-2 text-[14px] text-ink">{routineTitle(routine, group.list.profile)}</span>
        <span className="flex min-w-0 items-center gap-[5px] text-[12px] text-secondary-ink">
          <AgentAvatar contact={{ ...group.contact, activity: 'idle' }} size={14} showsStatus={false} />
          <span className="truncate">{group.contact.name}</span>
          {wentWrong && <span className="shrink-0 text-danger">· last run went wrong</span>}
        </span>
      </span>
    </button>
  )
}

const timeOf = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** "9:00 AM", or "96× from 12:00 AM" for one that runs often. */
export function times(entry: Pick<GroupWeekEntry, 'first' | 'count'>): string {
  return entry.count === 1 ? timeOf(entry.first) : `${entry.count}× from ${timeOf(entry.first)}`
}

/** "Today", "Tomorrow", then "Friday, Dec 12". */
export function dayTitle(start: number, now = Date.now()): string {
  const day = new Date(start)
  const today = new Date(now)
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
  const same = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  if (same(day, today)) return 'Today'
  if (same(day, tomorrow)) return 'Tomorrow'
  return day.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
}
