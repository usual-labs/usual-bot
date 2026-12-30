/**
 * Settings. A wide page is the Mac's window: a sidebar of pages grouped by who a change reaches
 * (`settingsMap.ts`), with Search above them and Ask Hermes below, and the page beside it. A phone
 * is iPhone's: the gateways first (the one in use opens Gateway, another switches to it), then the
 * same groups as a list. The shell shows it at `/settings/:tab` over the app, with its close button and Esc.
 */
import { Tabs as TabsPrimitive } from 'radix-ui'
import { AudioLines, Bell, ChartColumn, Check, ChevronLeft, ChevronRight, CircleHelp, FlaskConical, HardDrive, Lock, type LucideIcon, MessageSquareText, Network, Plus, Puzzle, Server, Settings } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { askHermes } from '@/features/askHermes/askHermes'
import { settingsPath, useIsPhone, useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { gatewayName, linkDotClass, NewsDot } from '@/features/sidebar/GatewayStatusButton'
import { NotificationSettings } from '@/features/notifications/NotificationSettings'
import { AppsSettings } from '@/features/settings/AppsSettings'
import { ConnectionSettings } from '@/features/settings/ConnectionSettings'
import { connectionStatus } from '@/features/settings/connectionStatus'
import { GeneralSettings } from '@/features/settings/GeneralSettings'
import { HelpSettings } from '@/features/settings/HelpSettings'
import { LabsSettings } from '@/features/settings/LabsSettings'
import { PrivacySettings } from '@/features/settings/PrivacySettings'
import { SettingsSearchField, SettingsSearchResults, useSectionJump } from '@/features/settings/SettingsSearch'
import { StorageSettings } from '@/features/settings/StorageSettings'
import { UsageSettings } from '@/features/usage/UsageSettings'
import { VoiceSettings } from '@/features/voice/VoiceSettings'
import { useWorthDoingCount, WorthDoingMark } from '@/features/settings/gateway/WorthDoingRow'
import { desktop } from '@/lib/desktop'
import { cn } from '@/lib/utils'
import { useActiveGateway, useApp } from '@/model/react'
import { type SettingsGroup, type SettingsPage, settingsGroups, settingsPageOf, settingsTitles } from '@/model/settings/settingsMap'

export type { SettingsPage }
export { settingsPageOf }

const icons: Record<SettingsPage, LucideIcon> = {
  general: Settings,
  notifications: Bell,
  voice: AudioLines,
  privacy: Lock,
  labs: FlaskConical,
  gateway: Network,
  usage: ChartColumn,
  storage: HardDrive,
  apps: Puzzle,
  help: CircleHelp
}

export function SettingsView() {
  const route = useShellRoute()
  const isPhone = useIsPhone()
  const page = settingsPageOf(route.kind === 'settings' ? route.tab : null)
  if (isPhone) {
    return <div className="thin-scroll h-full overflow-y-auto">{page ? <PhonePage page={page} /> : <PhoneList />}</div>
  }
  return <SettingsWindow page={page ?? 'general'} />
}

function content(page: SettingsPage, isPhone: boolean): ReactNode {
  switch (page) {
    case 'general':
      return <GeneralSettings />
    case 'notifications':
      return <NotificationSettings />
    case 'voice':
      return <VoiceSettings />
    case 'privacy':
      return <PrivacySettings />
    case 'labs':
      return <LabsSettings />
    case 'gateway':
      return <ConnectionSettings showsGateways={!isPhone} />
    case 'usage':
      // Its own form: a Bot's numbers open inside it.
      return <UsageSettings />
    case 'storage':
      return <StorageSettings />
    case 'apps':
      return <AppsSettings />
    case 'help':
      return <HelpSettings />
  }
}

/** A group's name over its pages, or none. The gateway's group is the gateway in use, with its dot. */
function GroupLabel({ group }: { group: SettingsGroup }) {
  const gateway = useActiveGateway()
  const app = useApp()
  if (group === 'device') return <span>{desktop ? 'This Mac' : 'This device'}</span>
  if (group === 'help' || !gateway) return null
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', linkDotClass(gateway.linkState))} />
      <span className="truncate">{gatewayName(app.activeGateway ?? gateway.summary)}</span>
    </span>
  )
}

/** The Mac's window: the pages down the side, the one chosen beside them. */
function SettingsWindow({ page }: { page: SettingsPage }) {
  const navigation = useShellNavigation()
  const gateway = useActiveGateway()
  const worthDoing = useWorthDoingCount(gateway)
  const [query, setQuery] = useState('')
  const scroller = useRef<HTMLDivElement>(null)
  const jump = useSectionJump(scroller, page)
  const [scrolled, setScrolled] = useState(false)
  // Each page starts at its top, with its big title.
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 })
    setScrolled(false)
  }, [page])
  const searching = query.trim() !== ''
  return (
    <TabsPrimitive.Root value={page} onValueChange={(next) => navigation.openSettings(next)} orientation="vertical" className="grid h-full grid-cols-[208px_minmax(0,1fr)]">
      <div className="flex min-h-0 flex-col gap-2 border-r border-border bg-pane px-2 pt-3 pb-2">
        <SettingsSearchField value={query} onChange={setQuery} />
        <TabsPrimitive.List aria-label="Settings" className="thin-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
          {settingsGroups.map(({ group, pages }) => (
            <div key={group} role="presentation" className="flex flex-col gap-px pb-2">
              <div role="presentation" className="flex h-6 items-end px-2 pb-0.5 text-[11.5px] text-secondary-ink">
                <GroupLabel group={group} />
              </div>
              {pages.map((id) => {
                const Icon = icons[id]
                return (
                  <TabsPrimitive.Trigger
                    key={id}
                    value={id}
                    onClick={() => setQuery('')}
                    className="flex h-8 items-center gap-2.5 rounded-md px-2 text-left text-[13.5px] text-ink outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=active]:bg-selection data-[state=active]:font-medium"
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
                    <span className="min-w-0 flex-1 truncate">{settingsTitles[id]}</span>
                    {id === 'gateway' && <WorthDoingMark count={worthDoing} />}
                  </TabsPrimitive.Trigger>
                )
              })}
            </div>
          ))}
        </TabsPrimitive.List>
        {gateway && (
          <button
            type="button"
            onClick={() => askHermes()}
            aria-description="Your main Bot sets up what Usual Bot has no screen for"
            className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface text-[13px] text-ink outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <MessageSquareText aria-hidden="true" className="size-3.5" />
            Ask Hermes
          </button>
        )}
      </div>
      <div className="flex min-h-0 flex-col">
        {/*
         * A row of its own above the page, a little taller than the close button: the scroll bar starts
         * under the button, and the line comes once the big title has scrolled away.
         */}
        <div aria-hidden="true" className={cn('flex h-14 shrink-0 items-center justify-center border-b px-14 text-[13.5px] font-medium text-ink transition-colors', scrolled && !searching ? 'border-border' : 'border-transparent text-transparent')}>
          {searching ? '' : settingsTitles[page]}
        </div>
        <div ref={scroller} onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 28)} className="thin-scroll relative min-h-0 flex-1 overflow-y-auto">
          {searching ? (
            <div className="mx-auto w-full max-w-[600px] px-6 pb-8">
              <SettingsSearchResults
                query={query}
                onOpen={(result) => {
                  setQuery('')
                  jump(result.page, result.section)
                  navigation.openSettings(result.page)
                }}
              />
            </div>
          ) : (
            settingsGroups
              .flatMap(({ pages }) => pages)
              .map((id) => (
                <TabsPrimitive.Content key={id} value={id} className="mx-auto w-full max-w-[600px] px-6 pb-8 outline-none">
                  {id === page && (
                    <>
                      <h2 className="mb-4 text-[20px] font-semibold text-ink">{settingsTitles[id]}</h2>
                      {id === 'usage' ? <div className="-mx-4">{content(id, false)}</div> : content(id, false)}
                    </>
                  )}
                </TabsPrimitive.Content>
              ))
          )}
        </div>
      </div>
    </TabsPrimitive.Root>
  )
}

/** iPhone's Settings list. */
function PhoneList() {
  const app = useApp()
  const gateway = useActiveGateway()
  const navigation = useShellNavigation()
  const worthDoing = useWorthDoingCount(gateway)
  return (
    <div className="flex min-h-full flex-col bg-window">
      <PhoneHeader title="Settings" />
      <div className="flex flex-col gap-6 px-4 pt-2 pb-10">
        <PhoneGroup>
          {app.gateways.map((saved) => {
            const inUse = saved.id === gateway?.id
            const hasNews = app.gatewaysWithNews.has(saved.id)
            return (
              <PhoneRow
                key={saved.id}
                onClick={() => (inUse ? navigation.openSettings('gateway') : saved.signedIn ? app.switchTo(saved.id) : app.addGateway())}
                hint={inUse ? undefined : 'Switches to this gateway'}
                leading={
                  <span className="relative grid size-11 shrink-0 place-items-center rounded-full bg-selection text-ink">
                    <Server aria-hidden="true" className="size-[18px]" />
                    <span aria-hidden="true" className={cn('absolute right-0 bottom-0 size-[11px] rounded-full border-2 border-window', inUse && gateway ? linkDotClass(gateway.linkState) : 'bg-secondary-ink')} />
                  </span>
                }
                trailing={inUse && worthDoing > 0 ? <WorthDoingMark count={worthDoing} /> : inUse ? (app.gateways.length > 1 ? <Check aria-label="In use" className="size-4 text-ink" /> : <ChevronRight aria-hidden="true" className="size-4 text-secondary-ink" />) : hasNews ? <NewsDot /> : null}
              >
                <span className="truncate text-[17px] font-medium text-ink">{gatewayName(saved)}</span>
                <span className="line-clamp-2 text-[14px] text-secondary-ink">
                  {inUse && gateway ? connectionStatus(gateway) : !saved.signedIn ? 'Signed out. Tap to sign in again.' : hasNews ? 'New notifications' : 'Tap to switch'}
                </span>
              </PhoneRow>
            )
          })}
          <PhoneRow
            onClick={() => app.addGateway()}
            disabled={!app.canAddGateway}
            leading={
              <span className="grid size-11 shrink-0 place-items-center">
                <Plus aria-hidden="true" className="size-[18px]" />
              </span>
            }
          >
            <span className="text-ink">Add Gateway</span>
            {app.isDemo && <span className="text-[14px] text-secondary-ink">The demo’s gateways are made up.</span>}
          </PhoneRow>
        </PhoneGroup>
        {settingsGroups.map(({ group, pages }) => {
          // The gateway in use heads the list already.
          const shown = pages.filter((id) => id !== 'gateway')
          return shown.length ? (
            <PhoneGroup key={group}>
              {shown.map((id) => (
                <PageRow key={id} page={id} />
              ))}
            </PhoneGroup>
          ) : null
        })}
      </div>
    </div>
  )
}

type ListState = { from?: string; fromList?: boolean } | null

/** A page pushed over the list, as iPhone's are: Back (the page's or the browser's) returns to it. */
function PageRow({ page }: { page: SettingsPage }) {
  const navigate = useNavigate()
  const location = useLocation()
  const Icon = icons[page]
  return (
    <PhoneRow
      onClick={() => navigate(settingsPath(page), { state: { ...(location.state as ListState), fromList: true } })}
      leading={
        <span className="grid size-11 shrink-0 place-items-center text-ink">
          <Icon aria-hidden="true" className="size-[18px]" />
        </span>
      }
      trailing={<ChevronRight aria-hidden="true" className="size-4 text-secondary-ink" />}
    >
      <span className="text-ink">{settingsTitles[page]}</span>
    </PhoneRow>
  )
}

function PhoneGroup({ children }: { children: ReactNode }) {
  return <div className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">{children}</div>
}

function PhoneRow({ children, leading, trailing, onClick, disabled, hint }: { children: ReactNode; leading: ReactNode; trailing?: ReactNode; onClick: () => void; disabled?: boolean; hint?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-description={hint}
      className="flex min-h-[52px] w-full items-center gap-3.5 px-3 py-1.5 text-left text-[16px] outline-none hover-fill focus-visible:bg-selection disabled:opacity-60"
    >
      {leading}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">{children}</span>
      {trailing}
    </button>
  )
}

/** A page of iPhone's Settings: Back to the list, its title in the middle. */
function PhonePage({ page }: { page: SettingsPage }) {
  const navigation = useShellNavigation()
  const navigate = useNavigate()
  const location = useLocation()
  // Opened from somewhere else (a link, the sidebar's menu): Back shows the list in its place.
  const back = () => ((location.state as ListState)?.fromList ? navigate(-1) : navigation.openSettings(null))
  return (
    <div className="flex min-h-full flex-col bg-window">
      <PhoneHeader
        title={settingsTitles[page]}
        back={
          <button
            type="button"
            onClick={back}
            className="flex h-11 items-center gap-0.5 rounded-full pr-3 pl-1 text-[16px] text-ink outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <ChevronLeft aria-hidden="true" className="size-5" />
            Settings
          </button>
        }
      />
      <div className={cn('pb-10', page === 'usage' ? '' : 'px-4 pt-2')}>{content(page, true)}</div>
    </div>
  )
}

function PhoneHeader({ title, back }: { title: string; back?: ReactNode }) {
  return (
    // The overlay's close button sits at the top right, 44 px from the edge.
    <div className="sticky top-0 z-[5] grid h-[62px] shrink-0 grid-cols-[1fr_auto_1fr] items-center bg-window px-2">
      <div className="justify-self-start">{back}</div>
      <h2 className="text-[17px] font-semibold text-ink">{title}</h2>
      <div />
    </div>
  )
}
