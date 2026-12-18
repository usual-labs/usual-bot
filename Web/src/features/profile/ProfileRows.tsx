/**
 * Port of UsualUI/Profile/ProfileRows.swift: the profile's pages as rows, one each, with what's in
 * it at a glance; a row opens its page in place, with a way back. Then Next Up, the routines that
 * run soonest, with their switches.
 *
 * The Simple view folds Skills, Allowed and Machine under an Advanced row (`advancedPages`). They
 * stay reachable there, so an Always allow can still be found and taken back.
 */
import { BookOpen, ChevronRight, Clock, LayoutGrid, type LucideIcon, Server, Settings2 } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { cn } from '@/lib/utils'
import { useModel } from '@/model/observable'
import type { MCPServerList } from '@/model/apps/MCPServerList'
import { type Routine, routineTitle, soonestRoutines } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import type { SkillList } from '@/model/skills/SkillList'
import { type ProfilePageExtension, type ProfilePageProps } from '@/features/profile/extensions'
import { ProfileSection, RowSwitch, relativeTime } from '@/features/profile/ProfileParts'
import { useChatPreferences } from '@/features/settings/chatPreferences'

/** A page of the profile, by its address under `/profile/`. */
export type ProfilePage = 'routines' | 'skills' | 'apps' | 'machine' | (string & {})

export const pageTitles: Record<string, string> = { routines: 'Routines', skills: 'Skills', apps: 'Apps', machine: 'Machine' }

/** Pages the Simple view keeps under its Advanced row, whichever of them the profile has. */
export const advancedPages: ReadonlySet<string> = new Set(['skills', 'allowed', 'machine'])

/** None rather than 0, as Routines and Apps say it. */
export function countWords(count: number): string {
  return count === 0 ? 'None' : count.toLocaleString()
}

/** The rows in the order shown: in Simple, the main ones, then whether the Advanced row is there, then what it folds. */
export function arrangeRows<T extends { id: string }>(rows: readonly T[], advanced: boolean): { main: T[]; folded: T[] } {
  if (advanced) return { main: [...rows], folded: [] }
  return { main: rows.filter((row) => !advancedPages.has(row.id)), folded: rows.filter((row) => advancedPages.has(row.id)) }
}

/** "0 on" reads as a fault; say whether there are none at all, or all are off. */
export function switchedOn(on: number, total: number): string {
  if (total === 0) return 'None'
  if (on === 0) return 'All off'
  return `${on} on`
}

export function ProfileRows({
  routines: sharedRoutines,
  skills: sharedSkills,
  apps: sharedApps,
  extensions,
  props,
  open
}: {
  routines: RoutineList
  skills: SkillList
  apps: MCPServerList
  extensions: readonly ProfilePageExtension[]
  props: ProfilePageProps
  open: (page: ProfilePage) => void
}) {
  // Nothing until the list has loaded, so a count is never a guess.
  const routines = useModel(sharedRoutines)
  const skills = useModel(sharedSkills)
  const apps = useModel(sharedApps)
  const rows: Array<{ id: string; title: string; icon: LucideIcon; value: ReactNode }> = [
    {
      id: 'routines',
      title: 'Routines',
      icon: Clock,
      value: routines.phase === 'ready' ? switchedOn(routines.routines.filter((item) => item.isOn).length, routines.routines.length) : null
    },
    { id: 'skills', title: 'Skills', icon: BookOpen, value: skills.phase === 'ready' ? countWords(skills.skills.filter((item) => item.enabled).length) : null },
    { id: 'apps', title: 'Apps', icon: LayoutGrid, value: apps.phase === 'ready' ? switchedOn(apps.servers.filter((item) => item.enabled).length, apps.servers.length) : null }
  ]
  for (const extension of extensions) {
    if (extension.hidden) continue
    const at = extension.after ? rows.findIndex((row) => row.id === extension.after) : -1
    const row = { id: extension.id, title: extension.title, icon: extension.icon, value: <ExtensionValue extension={extension} props={props} /> }
    rows.splice(at >= 0 ? at + 1 : rows.length, 0, row)
  }
  // What it's doing is already under its name. An outline like the others: a computer draws a filled screen.
  rows.push({ id: 'machine', title: 'Machine', icon: Server, value: null })
  const advanced = useChatPreferences().advancedView
  const [showsAdvanced, setShowsAdvanced] = useState(false)
  const { main, folded } = arrangeRows(rows, advanced)
  const row = ({ id, title, icon: Icon, value }: (typeof rows)[number]) => (
    <button key={id} type="button" onClick={() => open(id)} className={rowClass}>
      <Icon className="size-[17px] shrink-0 text-secondary-ink" strokeWidth={1.75} aria-hidden="true" />
      <span className="flex-1">{title}</span>
      {value !== null && <span className="text-secondary-ink">{value}</span>}
      <ChevronRight className="size-3.5 shrink-0 text-secondary-ink" aria-hidden="true" />
    </button>
  )
  const foldedNames = folded.map((item) => item.title)
  return (
    <ProfileSection title="Bot">
      {main.map(row)}
      {folded.length > 0 && (
        <button
          type="button"
          onClick={() => setShowsAdvanced(!showsAdvanced)}
          aria-expanded={showsAdvanced}
          aria-description={showsAdvanced ? `Hides ${andList(foldedNames)}` : andList(foldedNames)}
          className={rowClass}
        >
          <Settings2 className="size-[17px] shrink-0 text-secondary-ink" strokeWidth={1.75} aria-hidden="true" />
          <span className="flex-1">Advanced</span>
          {!showsAdvanced && <span className="truncate text-secondary-ink">{foldedNames.join(', ')}</span>}
          <ChevronRight className={cn('size-3.5 shrink-0 text-secondary-ink transition-transform duration-200', showsAdvanced && 'rotate-90')} aria-hidden="true" />
        </button>
      )}
      {showsAdvanced && folded.map(row)}
    </ProfileSection>
  )
}

const rowClass =
  'flex min-h-11 w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-left text-[14px] text-ink outline-none hover:bg-selection focus-visible:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset'

/** "Skills, Allowed and Machine". */
function andList(names: string[]): string {
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

function ExtensionValue({ extension, props }: { extension: ProfilePageExtension; props: ProfilePageProps }) {
  const value = extension.useValue?.(props) ?? null
  return value === null ? null : <>{value}</>
}

/**
 * The routines that run soonest, with their switches, under the rows. The whole list is on the
 * Routines page, which a row here opens; the switch beside it doesn't.
 */
export function NextRoutines({ list: shared, open, now = Date.now() }: { list: RoutineList; open: () => void; now?: number }) {
  const list = useModel(shared)
  const next = list.phase === 'ready' ? soonestRoutines(list.routines) : []
  if (!next.length) return null
  return (
    <ProfileSection title="Next Up">
      {next.map((routine) => (
        <NextRoutine key={routine.id} routine={routine} list={list} open={open} now={now} />
      ))}
    </ProfileSection>
  )
}

function NextRoutine({ routine, list, open, now }: { routine: Routine; list: RoutineList; open: () => void; now: number }) {
  const title = routineTitle(routine, list.profile)
  return (
    <div className="flex items-center gap-3 px-3.5 py-2">
      <button
        type="button"
        onClick={open}
        className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        aria-description="Opens Routines"
      >
        <span className="line-clamp-2 text-[14px] text-ink">{title}</span>
        {routine.nextRun !== undefined && <span className="text-[12.5px] text-secondary-ink">{relativeTime(routine.nextRun, now)}</span>}
      </button>
      <RowSwitch label={title} checked={routine.isOn} onChange={(on) => list.setOn(on, routine)} />
    </div>
  )
}
