/**
 * The calendar on the Routines page: a week in seven columns, each day's runs under Morning, Afternoon and
 * Evening, what runs often across the top, and the routines with nothing in the week below. A page too
 * narrow for the columns lists the days one under another (`RoutineDays.tsx`).
 */
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { RowOpener, RowSwitch } from '@/features/profile/ProfileParts'
import { cellName, dayTitle, isSameDay, runName, runWords, timeIn, weekTitle } from '@/features/routines/calendarWords'
import { errorLine, scheduleLine, scheduleWords, separator } from '@/features/routines/routineWords'
import { RoutineDays } from '@/features/routines/RoutineDays'
import { cn } from '@/lib/utils'
import { type AllDayRoutine, type BotRoutine, type CalendarRun, type DayPart, dayParts, lastWentWrong, routineCalendar } from '@/model/routines/calendar'
import type { RoutineGroup } from '@/model/routines/groups'
import { routineTitle } from '@/model/routines/routine'
import type { ScheduleChoice } from '@/model/routines/schedule'

/** All-day rows before the rest wait behind "more": the week stays in view. */
const mostAllDay = 3

const partTitles: Record<DayPart, string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' }

export function RoutineCalendar({
  groups,
  wide,
  open,
  create,
  now = Date.now()
}: {
  groups: RoutineGroup[]
  wide: boolean
  open: (item: BotRoutine) => void
  /** New Routine at the time of an empty place in the week; absent while none can be made. */
  create?: (start: ScheduleChoice) => void
  now?: number
}) {
  const [week, setWeek] = useState(0)
  const calendar = routineCalendar(groups, now, week)
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <div className="flex min-h-8 flex-wrap items-center gap-3">
          <h2 className="text-[17px] font-semibold text-ink">{weekTitle(calendar.days.map((day) => day.start))}</h2>
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="icon-sm" className="text-secondary-ink" aria-label="Week before" disabled={week === 0} onClick={() => setWeek(week - 1)}>
              <ChevronLeft aria-hidden="true" />
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={week === 0} onClick={() => setWeek(0)}>
              Today
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" className="text-secondary-ink" aria-label="Week after" onClick={() => setWeek(week + 1)}>
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        </div>
        {wide ? <WeekGrid calendar={calendar} now={now} open={open} create={create} /> : <RoutineDays calendar={calendar} now={now} open={open} />}
      </div>
      <OtherRoutines title="Not in this week" items={calendar.notThisWeek} open={open} />
      <OtherRoutines title="Paused" items={calendar.off} open={open} />
    </div>
  )
}

function WeekGrid({ calendar, now, open, create }: { calendar: ReturnType<typeof routineCalendar>; now: number; open: (item: BotRoutine) => void; create?: (start: ScheduleChoice) => void }) {
  const { days, allDay } = calendar
  return (
    <div className="grid grid-cols-[76px_repeat(7,minmax(0,1fr))] border-b border-border">
      <span />
      {days.map((day) => {
        const date = new Date(day.start)
        const isToday = isSameDay(day.start, now)
        return (
          <h3 key={day.start} aria-label={dayTitle(day.start, now)} className={cn('flex items-baseline gap-1.5 px-2.5 pt-1.5 pb-2 text-[13px] font-normal', isToday ? 'text-new-line' : 'text-ink')}>
            {isToday ? 'Today' : date.toLocaleDateString(undefined, { weekday: 'short' })}
            <span className="text-[16px] font-semibold tabular-nums">{date.getDate()}</span>
          </h3>
        )
      })}
      {allDay.length > 0 && <AllDay items={allDay} open={open} />}
      {dayParts.map((part) => (
        <PartRow key={part} title={partTitles[part]}>
          {days.map((day) => {
            const runs = day.parts[part]
            const start = create ? timeIn(day.start, part, now) : null
            const name = cellName(day.start, part, now)
            return (
              <div
                key={day.start}
                role={runs.length > 0 ? 'group' : undefined}
                aria-label={runs.length > 0 ? name : undefined}
                className="flex min-h-16 min-w-0 flex-col gap-1 border-t border-l border-border p-1.5"
              >
                {runs.map((run) => (
                  <RunBlock key={`${run.group.contact.id} ${run.routine.id} ${run.state} ${run.at}`} run={run} open={() => open(run)} />
                ))}
                {start && (
                  // Out of the Tab order: 21 of these, and New Routine at the top does the same.
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={`New Routine, ${name}`}
                    onClick={() => create?.(start)}
                    className="group/add grid min-h-6 flex-1 place-items-center rounded-md text-secondary-ink outline-none hover-fill"
                  >
                    <Plus aria-hidden="true" className="size-4 opacity-0 group-hover/add:opacity-100" />
                  </button>
                )}
              </div>
            )
          })}
        </PartRow>
      ))}
    </div>
  )
}

function PartRow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <span className="border-t border-border pt-3 text-[12px] text-secondary-ink">{title}</span>
      {children}
    </>
  )
}

const blockLook = 'flex min-w-0 items-center gap-2 rounded-lg border border-border bg-surface text-left outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50'

function RunBlock({ run, open }: { run: CalendarRun; open: () => void }) {
  const { group, routine } = run
  const title = routineTitle(routine, group.list.profile)
  return (
    <button
      type="button"
      onClick={open}
      title={`${title}${separator}${group.contact.name}`}
      aria-label={runName(run)}
      aria-description="Shows the routine"
      className={cn(blockLook, 'px-2 py-1.5', run.state === 'done' && !run.wentWrong && 'text-secondary-ink')}
    >
      <AgentAvatar contact={{ ...group.contact, activity: 'idle' }} size={22} showsStatus={false} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('line-clamp-2 text-[12.5px] leading-snug [overflow-wrap:anywhere]', run.wentWrong ? 'text-danger' : run.state !== 'done' && 'text-ink')}>{title}</span>
        <span className={cn('text-[11.5px] tabular-nums', run.wentWrong ? 'text-danger' : 'text-secondary-ink')}>{runWords(run)}</span>
      </span>
    </button>
  )
}

/** What runs often, each as a bar over the days it runs on. */
function AllDay({ items, open }: { items: AllDayRoutine[]; open: (item: BotRoutine) => void }) {
  const [all, setAll] = useState(false)
  const shown = all ? items : items.slice(0, mostAllDay)
  const rest = items.length - mostAllDay
  return (
    <PartRow title="All day">
      <div role="group" aria-label="All day" className="col-span-7 flex flex-col gap-1 border-t border-l border-border p-1.5">
        {shown.map((item) => (
          <div key={`${item.group.contact.id} ${item.routine.id}`} className="grid grid-cols-7">
            {item.spans.map((span) => (
              <AllDayBar key={span.from} item={item} open={() => open(item)} style={{ gridColumn: `${span.from + 1} / ${span.to + 2}`, gridRow: 1 }} />
            ))}
          </div>
        ))}
        {rest > 0 && (
          <Button type="button" variant="ghost" size="xs" className="self-start text-secondary-ink" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Show less' : `${rest} more`}
          </Button>
        )}
      </div>
    </PartRow>
  )
}

function AllDayBar({ item, open, style }: { item: AllDayRoutine; open: () => void; style: React.CSSProperties }) {
  const { group, routine } = item
  const title = routineTitle(routine, group.list.profile)
  const line = scheduleLine(routine, group.list.isRunning(routine))
  const news = line.wentWrong ?? line.running
  const often = scheduleWords(routine)
  return (
    <button
      type="button"
      onClick={open}
      title={`${title}${separator}${group.contact.name}`}
      aria-label={[title, group.contact.name, often, news].filter(Boolean).join(', ')}
      aria-description="Shows the routine"
      style={style}
      className={cn(blockLook, 'mr-0.5 px-2 py-1 text-[12.5px]')}
    >
      <AgentAvatar contact={{ ...group.contact, activity: 'idle' }} size={18} showsStatus={false} />
      <span className={cn('truncate', lastWentWrong(routine) && !line.running ? 'text-danger' : 'text-ink')}>{title}</span>
      <span className="truncate text-secondary-ink">
        {often}
        {news && separator}
        {line.running && <span className="text-ink">{line.running}</span>}
        {line.wentWrong && <span className="text-danger">{line.wentWrong}</span>}
      </span>
    </button>
  )
}

/** Routines with no place in the week, each with its switch. */
function OtherRoutines({ title, items, open }: { title: string; items: BotRoutine[]; open: (item: BotRoutine) => void }) {
  const id = useId()
  if (items.length === 0) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h2 id={id} className="text-[13px] font-medium text-ink">
        {title} <span className="font-normal text-secondary-ink tabular-nums">{items.length}</span>
      </h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] gap-x-8">
        {items.map((item) => (
          <OtherRow key={`${item.group.contact.id} ${item.routine.id}`} item={item} open={() => open(item)} />
        ))}
      </div>
    </section>
  )
}

function OtherRow({ item: { group, routine }, open }: { item: BotRoutine; open: () => void }) {
  const title = routineTitle(routine, group.list.profile)
  const line = scheduleLine(routine, group.list.isRunning(routine))
  const news = line.wentWrong ?? line.running
  return (
    <div className="flex min-w-0 items-center gap-2.5 py-1.5" title={errorLine(routine) ?? undefined}>
      <AgentAvatar contact={{ ...group.contact, activity: 'idle' }} size={24} showsStatus={false} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[13px] text-ink">{title}</span>
        <span className="text-[12px] text-secondary-ink">
          {line.words}
          {news && separator}
          {news && <span className={line.wentWrong ? 'text-danger' : 'text-ink'}>{news}</span>}
        </span>
      </span>
      <RowOpener label={title} hint="Shows the routine and its runs" onOpen={open} />
      <RowSwitch label={title} checked={routine.isOn} disabled={routine.isFinished} onChange={(on) => group.list.setOn(on, routine)} />
    </div>
  )
}
