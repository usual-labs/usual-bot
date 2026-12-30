/**
 * Every Bot's routines in one place: a calendar of when they run, or the Inbox of their results. It's a page
 * of its own (`/g/:id/routines`), in the chat's place beside the sidebar, or the whole page when that's
 * narrow. A routine opens in a sheet over it; a result opens beside the Inbox, or in a sheet where it's narrow.
 */
import { ChevronLeft, Plus, TriangleAlert, WifiOff } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ProfileLoading, ProfileNote } from '@/features/profile/ProfileParts'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'
import { InboxResultPane, InboxResultSheet } from '@/features/routines/InboxResult'
import { InboxList } from '@/features/routines/InboxView'
import { NewRoutine } from '@/features/routines/NewRoutine'
import { RoutineCalendar } from '@/features/routines/RoutineCalendar'
import { RoutineDetail } from '@/features/routines/RoutineDetail'
import { useRoutineRefresh } from '@/features/routines/useRoutineRefresh'
import { useWide } from '@/features/routines/useWide'
import { useShellNavigation } from '@/features/shell/navigation'
import { local } from '@/lib/storage'
import { cn } from '@/lib/utils'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type Observable, useModel } from '@/model/observable'
import { type RoutineGroup, routineGroups, wentWrongCount } from '@/model/routines/groups'
import { refreshInbox, resultId, routineInbox } from '@/model/routines/inbox'
import type { ScheduleChoice } from '@/model/routines/schedule'

type Mode = 'calendar' | 'inbox'
/** Kept on this device. */
export const modeKey = 'routinesMode'

/** Room for the week's seven columns, and for a result beside the Inbox. */
const wideEnough = 820

/** What the sheet over the page shows. `start`: the time picked in the week. */
type Sheet = { kind: 'whose'; start?: ScheduleChoice } | { kind: 'new'; contactId: string; start?: ScheduleChoice } | { kind: 'routine'; contactId: string; id: string }

/** Re-renders when any of `models` changes. */
function useModels(models: Observable[]) {
  const store = useMemo(
    () => ({
      subscribe: (listener: () => void) => {
        const offs = models.map((model) => model.subscribe(listener))
        return () => offs.forEach((off) => off())
      },
      snapshot: () => models.map((model) => model.snapshot()).join(' ')
    }),
    [models]
  )
  useSyncExternalStore(store.subscribe, store.snapshot)
}

export function AllRoutinesPage({ gateway: shared, isPhone }: { gateway: GatewayModel; isPhone: boolean }) {
  const gateway = useModel(shared)
  const navigation = useShellNavigation()
  const contacts = gateway.contacts
  const hidden = gateway.hiddenBots
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the Bots name the groups
  const groups = useMemo(() => routineGroups(gateway), [gateway, contacts, hidden])
  const lists = useMemo(() => groups.map((group) => group.list), [groups])
  useModels(lists)
  const inbox = useModel(routineInbox(gateway))
  const online = gateway.linkState.kind === 'online'
  const [chosen, setChosen] = useState<Mode>(() => (local.get(modeKey) === 'inbox' ? 'inbox' : 'calendar'))
  const choose = (next: Mode) => {
    setChosen(next)
    local.set(modeKey, next)
  }
  // A notification about a result opens the Inbox, here already or not.
  const { search, pathname } = useLocation()
  const navigate = useNavigate()
  const asksForInbox = new URLSearchParams(search).get('show') === 'inbox'
  useEffect(() => {
    if (!asksForInbox) return
    local.set(modeKey, 'inbox')
    setChosen('inbox')
    void navigate(pathname, { replace: true })
  }, [asksForInbox, navigate, pathname])
  // The Inbox chosen on a gateway without one shows the calendar.
  const mode = chosen === 'inbox' && inbox.isAvailable ? 'inbox' : 'calendar'
  const page = useRef<HTMLElement>(null)
  const wide = useWide(page, wideEnough, !isPhone)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  // Every Bot's, while this shows; templates load when New Routine opens.
  useRoutineRefresh(lists, online, false)
  useInboxRefresh(gateway, mode === 'inbox' && online)
  // Leaving the Inbox lets go of the result open there, and of its session.
  const model = routineInbox(gateway)
  useEffect(() => (mode === 'inbox' ? () => model.close() : undefined), [mode, model])

  const groupOf = (contactId: string) => groups.find((group) => group.contact.id === contactId)
  const botOf = (profile: string) => groups.find((group) => group.list.profile === profile)
  const ready = groups.filter((group) => group.list.phase === 'ready')
  const create = (start?: ScheduleChoice) => setSheet(ready.length === 1 ? { kind: 'new', contactId: ready[0]!.contact.id, start } : { kind: 'whose', start })
  const closeSheet = () => setSheet(null)
  const unread = inbox.unreadCount
  const chat = mode === 'inbox' ? inbox.chat : null
  const from = chat ? botOf(chat.result.profile) : undefined
  const agentName = from?.contact.name ?? chat?.result.profile ?? ''
  const list = <InboxList inbox={inbox} contactOf={(profile) => botOf(profile)?.contact} open={(result) => inbox.open(result)} online={online} />

  const modes = (
    <ToggleGroup type="single" variant="outline" size="sm" aria-label="Show" value={mode} onValueChange={(value) => value && choose(value as Mode)}>
      <ToggleGroupItem value="calendar" className="px-5">
        Calendar
      </ToggleGroupItem>
      {inbox.isAvailable && (
        <ToggleGroupItem value="inbox" className="px-5" aria-label={unread > 0 ? `Inbox, ${unread} unread` : 'Inbox'}>
          {unread > 0 ? `Inbox (${unread})` : 'Inbox'}
        </ToggleGroupItem>
      )}
    </ToggleGroup>
  )

  return (
    <main ref={page} className="flex h-full min-w-0 flex-1 flex-col bg-pane" aria-labelledby="routines-title">
      <header className={cn('desktop-drag grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2', isPhone ? 'h-[60px] px-3' : 'h-[54px] px-5')}>
        {isPhone ? (
          <IconButton label="Chats" tip="Back to Chats" icon={ChevronLeft} size={44} onClick={() => navigation.closeRoutines()} />
        ) : (
          <h1 id="routines-title" className="text-[15px] font-semibold text-ink">
            Routines
          </h1>
        )}
        {isPhone ? (
          <h1 id="routines-title" className="text-[17px] font-semibold text-ink">
            Routines
          </h1>
        ) : (
          modes
        )}
        <div className="justify-self-end">
          {isPhone ? (
            <IconButton label="New Routine" tip="New Routine" icon={Plus} size={44} disabled={ready.length === 0} onClick={() => create()} />
          ) : (
            <Button type="button" variant="outline" size="sm" disabled={ready.length === 0} onClick={() => create()}>
              <Plus aria-hidden="true" />
              New Routine
            </Button>
          )}
        </div>
      </header>
      {isPhone && <div className="flex justify-center px-4 pb-2">{modes}</div>}
      <PageNotes online={online} failing={mode === 'calendar' ? wentWrongCount(groups) : 0} groups={groups} />
      {mode === 'calendar' ? (
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
          <div className={cn('w-full px-5 pt-1 pb-8', wide ? 'mx-auto max-w-[1800px]' : 'max-w-[680px]')}>
            {groups.some((group) => group.list.routines.length > 0) ? (
              <RoutineCalendar groups={groups} wide={wide} open={({ group, routine }) => setSheet({ kind: 'routine', contactId: group.contact.id, id: routine.id })} create={ready.length > 0 ? create : undefined} />
            ) : (
              <NoRoutines groups={groups} online={online} />
            )}
          </div>
        </div>
      ) : wide ? (
        <div className="flex min-h-0 flex-1 border-t border-border">
          <div className="thin-scroll w-[380px] shrink-0 overflow-y-auto border-r border-border p-2 pt-3">{list}</div>
          {chat ? (
            <InboxResultPane
              key={resultId(chat.result)}
              inbox={inbox}
              chat={chat}
              contact={from?.contact}
              agentName={agentName}
              online={online}
              openRoutine={from?.list.routine(chat.result.routineId) ? () => setSheet({ kind: 'routine', contactId: from.contact.id, id: chat.result.routineId }) : undefined}
            />
          ) : (
            <p className="grid flex-1 place-items-center text-[13.5px] text-secondary-ink">{inbox.results.length > 0 && 'Choose a result to read it.'}</p>
          )}
        </div>
      ) : (
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[680px] px-3 pt-1 pb-8">{list}</div>
        </div>
      )}
      {sheet?.kind === 'whose' && <WhoseRoutine groups={ready} choose={(contactId) => setSheet({ kind: 'new', contactId, start: sheet.start })} cancel={closeSheet} />}
      {sheet?.kind === 'new' && <SheetFor group={groupOf(sheet.contactId)}>{(group) => <NewRoutine list={group.list} agentName={group.contact.name} start={sheet.start} done={closeSheet} />}</SheetFor>}
      {sheet?.kind === 'routine' && (
        <SheetFor group={groupOf(sheet.contactId)}>{(group) => <RoutineDetail list={group.list} id={sheet.id} agentName={group.contact.name} contact={group.contact} close={closeSheet} />}</SheetFor>
      )}
      {chat && !wide && <InboxResultSheet key={resultId(chat.result)} inbox={inbox} chat={chat} agentName={agentName} online={online} done={() => inbox.close()} />}
    </main>
  )
}

/** A sheet for a Bot that's still there; a Bot gone meanwhile closes it. */
function SheetFor({ group, children }: { group: RoutineGroup | undefined; children: (group: RoutineGroup) => ReactNode }) {
  return group ? <>{children(group)}</> : null
}

/** Offline, what went wrong last time, and a switch the gateway refused. */
function PageNotes({ online, failing, groups }: { online: boolean; failing: number; groups: RoutineGroup[] }) {
  const problems = groups.filter((group) => group.list.problem)
  if (online && failing === 0 && problems.length === 0) return null
  return (
    <div className="flex flex-col gap-1 px-5 pb-2 text-[13px]">
      {!online && (
        <p className="flex items-start gap-1.5 text-secondary-ink">
          <WifiOff className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          Offline. These may be out of date.
        </p>
      )}
      {failing > 0 && (
        <p className="flex items-start gap-1.5 font-medium text-danger">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          {failing === 1 ? '1 routine went wrong last time.' : `${failing} routines went wrong last time.`}
        </p>
      )}
      {problems.map((group) => (
        <p key={group.contact.id} className="text-danger" role="alert">
          {group.contact.name}: {group.list.problem}
        </p>
      ))}
    </div>
  )
}

function NoRoutines({ groups, online }: { groups: RoutineGroup[]; online: boolean }) {
  if (online && groups.some((group) => group.list.phase === 'loading')) return <ProfileLoading label="Loading routines" />
  const failure = groups.find((group) => group.list.phase === 'failed')?.list.failure
  return <ProfileNote>{failure ?? 'No routines yet. Press New Routine, or ask a Bot in its chat.'}</ProfileNote>
}

/** New Routine's first question here, where every Bot's are. */
function WhoseRoutine({ groups, choose, cancel }: { groups: RoutineGroup[]; choose: (contactId: string) => void; cancel: () => void }) {
  return (
    <SheetForm title="New Routine" cancel={cancel}>
      <SheetSection title="Which Bot runs it?">
        <div className="flex flex-col gap-1">
          {groups.map(({ contact }) => (
            <button key={contact.id} type="button" onClick={() => choose(contact.id)} className="flex w-full items-center gap-3 rounded-lg px-1.5 py-1.5 text-left text-[14px] text-ink outline-none hover-fill focus-visible:bg-selection">
              <AgentAvatar contact={{ ...contact, activity: 'idle' }} size={28} showsStatus={false} />
              <span className="truncate">{contact.name}</span>
            </button>
          ))}
        </div>
      </SheetSection>
    </SheetForm>
  )
}

/** Every 30 seconds while the Inbox shows: a result filed, or read somewhere else. */
function useInboxRefresh(gateway: GatewayModel, showing: boolean) {
  useEffect(() => {
    if (!showing) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      await refreshInbox(gateway)
      if (!stopped) timer = setTimeout(() => void read(), 30_000)
    }
    void read()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [gateway, showing])
}
