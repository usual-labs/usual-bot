/**
 * Port of UsualUI/Routines/AllRoutinesView.swift and RoutinesWindow.swift: every Bot's routines in
 * one place, a list grouped by Bot with the soonest to run first, the coming week day by day, or the
 * Inbox of results. On the web it's a page of its own (`/g/:id/routines`) where the Mac opens a
 * window: in the chat's place beside the sidebar, or the whole page on a phone. A routine or a result
 * opens in a sheet over it, as on iPhone.
 */
import { ChevronLeft, Plus, TriangleAlert, WifiOff } from 'lucide-react'
import { type ReactNode, useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { IconButton } from '@/components/IconButton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { local } from '@/lib/storage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type Observable, useModel } from '@/model/observable'
import { orderedGroups, orderedRoutines, type RoutineGroup, routineGroups, wentWrongCount } from '@/model/routines/groups'
import { refreshInbox, resultId, routineInbox } from '@/model/routines/inbox'
import { ProfileLoading, ProfileNote, ProfileSection, SectionAction } from '@/features/profile/ProfileParts'
import { InboxList, InboxResultSheet } from '@/features/routines/InboxView'
import { NewRoutine } from '@/features/routines/NewRoutine'
import { RoutineDetail } from '@/features/routines/RoutineDetail'
import { RoutineRow } from '@/features/routines/RoutinesPage'
import { RoutineWeekView } from '@/features/routines/RoutineWeekView'
import { useRoutineRefresh } from '@/features/routines/useRoutineRefresh'
import { useShellNavigation } from '@/features/shell/navigation'

type Mode = 'list' | 'week' | 'inbox'
/** Kept per browser, as the Mac keeps it in `UserDefaults`. */
export const modeKey = 'routinesMode'

/** What the sheet over the page shows. */
type Sheet = { kind: 'new'; contactId: string } | { kind: 'routine'; contactId: string; id: string } | { kind: 'result' }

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
  const [chosen, setChosen] = useState<Mode>(() => {
    const kept = local.get(modeKey)
    return kept === 'week' || kept === 'inbox' ? kept : 'list'
  })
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
  // The Inbox chosen on a gateway without one shows the list.
  const mode = chosen === 'inbox' && !inbox.isAvailable ? 'list' : chosen
  const [sheet, setSheet] = useState<Sheet | null>(null)
  // Every Bot's, while this shows; templates load when New Routine opens.
  useRoutineRefresh(lists, online, false)
  useInboxRefresh(gateway, mode === 'inbox' && online)

  const shown = orderedGroups(groups)
  const failing = wentWrongCount(groups)
  const groupOf = (contactId: string) => groups.find((group) => group.contact.id === contactId)
  const contactOf = (profile: string) => groups.find((group) => group.list.profile === profile)?.contact
  const openResult = (result: Parameters<typeof inbox.open>[0]) => {
    inbox.open(result)
    setSheet({ kind: 'result' })
  }
  const closeSheet = () => {
    if (sheet?.kind === 'result') inbox.close()
    setSheet(null)
  }
  const unread = inbox.unreadCount

  return (
    <main className="flex h-full min-w-0 flex-1 flex-col bg-pane" aria-labelledby="routines-title">
      <header className={isPhone ? 'flex h-[60px] shrink-0 items-center gap-2 px-3' : 'flex h-[54px] shrink-0 items-center justify-center px-4'}>
        {isPhone && <IconButton label="Chats" tip="Back to Chats" icon={ChevronLeft} size={44} onClick={() => navigation.closeRoutines()} />}
        <h1 id="routines-title" className={isPhone ? 'flex-1 text-center text-[17px] font-semibold text-ink' : 'text-[15px] font-semibold text-ink'}>
          Routines
        </h1>
        {isPhone && <span className="size-11 shrink-0" />}
      </header>
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[640px] flex-col gap-5 px-4 pt-2 pb-8">
          <div className="flex flex-col gap-2.5">
            <ToggleGroup type="single" variant="outline" size="sm" aria-label="Show" value={mode} onValueChange={(value) => value && choose(value as Mode)} className="w-full">
              <ToggleGroupItem value="list" className="flex-1">
                List
              </ToggleGroupItem>
              <ToggleGroupItem value="week" className="flex-1">
                Week
              </ToggleGroupItem>
              {inbox.isAvailable && (
                <ToggleGroupItem value="inbox" className="flex-1" aria-label={unread > 0 ? `Inbox, ${unread} unread` : 'Inbox'}>
                  {unread > 0 ? `Inbox (${unread})` : 'Inbox'}
                </ToggleGroupItem>
              )}
            </ToggleGroup>
            {!online && (
              <p className="flex items-start gap-1.5 px-1 text-[12.5px] text-secondary-ink">
                <WifiOff className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                Offline. These may be out of date.
              </p>
            )}
            {failing > 0 && (
              <p className="flex items-start gap-1.5 px-1 text-[13px] font-medium text-danger">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {failing === 1 ? '1 routine went wrong last time, marked in red.' : `${failing} routines went wrong last time, marked in red.`}
              </p>
            )}
          </div>
          {mode === 'list' && <RoutineGroups groups={shown} online={online} open={(contactId, id) => setSheet({ kind: 'routine', contactId, id })} create={(contactId) => setSheet({ kind: 'new', contactId })} />}
          {mode === 'week' && <RoutineWeekView groups={shown} open={(group, id) => setSheet({ kind: 'routine', contactId: group.contact.id, id })} />}
          {mode === 'inbox' && <InboxList inbox={inbox} contactOf={contactOf} open={openResult} online={online} />}
        </div>
      </div>
      {sheet?.kind === 'new' && <SheetFor group={groupOf(sheet.contactId)}>{(group) => <NewRoutine list={group.list} agentName={group.contact.name} done={closeSheet} />}</SheetFor>}
      {sheet?.kind === 'routine' && (
        <SheetFor group={groupOf(sheet.contactId)}>{(group) => <RoutineDetail list={group.list} id={sheet.id} agentName={group.contact.name} close={closeSheet} />}</SheetFor>
      )}
      {sheet?.kind === 'result' && inbox.chat && (
        <InboxResultSheet key={resultId(inbox.chat.result)} chat={inbox.chat} agentName={contactOf(inbox.chat.result.profile)?.name ?? inbox.chat.result.profile} online={online} done={closeSheet} />
      )}
    </main>
  )
}

/** A sheet for a Bot that's still there; a Bot gone meanwhile closes it. */
function SheetFor({ group, children }: { group: RoutineGroup | undefined; children: (group: RoutineGroup) => ReactNode }) {
  return group ? <>{children(group)}</> : null
}

/** The list: each Bot's routines under its name, then the Bots with none, to add one. */
function RoutineGroups({ groups, online, open, create }: { groups: RoutineGroup[]; online: boolean; open: (contactId: string, id: string) => void; create: (contactId: string) => void }) {
  const withRoutines = groups.filter((group) => group.list.routines.length > 0)
  const without = groups.filter((group) => group.list.phase === 'ready' && group.list.routines.length === 0)
  const failure = groups.find((group) => group.list.phase === 'failed')?.list.failure
  return (
    <>
      {withRoutines.length === 0 && (
        <ProfileSection>
          {groups.some((group) => group.list.phase === 'loading') && online ? (
            <ProfileLoading label="Loading routines" />
          ) : (
            <ProfileNote>{failure ?? 'No routines yet. Add one on a Bot’s page, or ask the Bot in chat.'}</ProfileNote>
          )}
        </ProfileSection>
      )}
      {withRoutines.map((group) => (
        <BotSection key={group.contact.id} group={group} create={() => create(group.contact.id)}>
          {orderedRoutines(group.list.routines).map((routine) => (
            <RoutineRow key={routine.id} routine={routine} list={group.list} open={() => open(group.contact.id, routine.id)} />
          ))}
          {group.list.problem && <ProfileNote tone="danger">{group.list.problem}</ProfileNote>}
        </BotSection>
      ))}
      {withRoutines.length > 0 && without.length > 0 && (
        <ProfileSection title="No routines yet">
          {without.map((group) => (
            <button
              key={group.contact.id}
              type="button"
              onClick={() => create(group.contact.id)}
              className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2.5 text-left text-[14px] text-ink outline-none hover:bg-selection/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
            >
              <Plus className="size-4 text-secondary-ink" aria-hidden="true" />
              New Routine for {group.contact.name}
            </button>
          ))}
        </ProfileSection>
      )}
    </>
  )
}

/** A Bot's routines under its avatar and name, with New Routine for it. */
function BotSection({ group, create, children }: { group: RoutineGroup; create: () => void; children: ReactNode }) {
  const id = useId()
  const name = group.contact.name
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1.5">
      <div className="flex min-h-7 items-center gap-2 px-1">
        <AgentAvatar contact={{ ...group.contact, activity: 'idle' }} size={22} showsStatus={false} />
        <h2 id={id} className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-ink">
          {name}
        </h2>
        <SectionAction label={`New Routine for ${name}`} tip="New Routine" icon={Plus} onClick={create} disabled={group.list.phase !== 'ready'} />
      </div>
      <div className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">{children}</div>
    </section>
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
