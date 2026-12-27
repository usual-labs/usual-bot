/**
 * Port of UsualUI/Settings/SettingsView.swift: preferences for this browser; Bot and gateway
 * administration stay in Hermes.
 *
 * A wide page is the Mac's Settings window: a tab for each page across the top, each a grouped
 * form. A phone is iPhone's: the gateways first (the one in use opens Connection, another switches
 * to it), Usage with them, then the other pages, and About at the end. The shell shows it at
 * `/settings/:tab` over the app, with its close button and Esc. Plugins is a tab here; the Mac opens
 * it as a sheet from the sidebar's puzzle piece, which here opens this tab.
 */
import { Tabs as TabsPrimitive } from 'radix-ui'
import { AudioLines, Bell, ChartColumn, Check, ChevronLeft, ChevronRight, Lock, type LucideIcon, Network, Plus, Puzzle, Server, Settings } from 'lucide-react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { settingsPath, useIsPhone, useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { gatewayName, linkDotClass, NewsDot } from '@/features/sidebar/GatewayStatusButton'
import { NotificationSettings } from '@/features/notifications/NotificationSettings'
import { AboutSection } from '@/features/settings/About'
import { ConnectionSettings, useGatewayChange } from '@/features/settings/ConnectionSettings'
import { connectionStatus } from '@/features/settings/connectionStatus'
import { GeneralSettings } from '@/features/settings/GeneralSettings'
import { PrivacySettings } from '@/features/settings/PrivacySettings'
import { PluginsSettings } from '@/features/settings/PluginsSettings'
import { UsageSettings } from '@/features/usage/UsageSettings'
import { VoiceSettings } from '@/features/voice/VoiceSettings'
import { useWorthDoingCount, WorthDoingMark } from '@/features/settings/gateway/WorthDoingRow'
import { appLock } from '@/lib/appLock'
import { cn } from '@/lib/utils'
import { useActiveGateway, useApp } from '@/model/react'

export type SettingsPage = 'general' | 'notifications' | 'voice' | 'privacy' | 'gateway' | 'usage' | 'plugins'

export const settingsPages: Array<{ id: SettingsPage; title: string; icon: LucideIcon }> = [
  { id: 'general', title: 'General', icon: Settings },
  { id: 'notifications', title: 'Notifications', icon: Bell },
  { id: 'voice', title: 'Voice', icon: AudioLines },
  // The app lock, which only Usual Bot Desktop has.
  ...(appLock.state ? [{ id: 'privacy' as const, title: 'Privacy', icon: Lock }] : []),
  { id: 'gateway', title: 'Gateway', icon: Network },
  { id: 'usage', title: 'Usage', icon: ChartColumn },
  { id: 'plugins', title: 'Plugins', icon: Puzzle }
]

/** The page an address names; anything else is General (or, on a phone, the list). */
export function settingsPageOf(tab: string | null): SettingsPage | null {
  // Connection became Gateway: links and bookmarks to the old page land on it.
  if (tab === 'connection') return 'gateway'
  return settingsPages.some((page) => page.id === tab) ? (tab as SettingsPage) : null
}

export function SettingsView() {
  const route = useShellRoute()
  const isPhone = useIsPhone()
  const page = settingsPageOf(route.kind === 'settings' ? route.tab : null)
  if (isPhone) return page ? <PhonePage page={page} /> : <PhoneList />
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
    case 'gateway':
      return <ConnectionSettings showsGateways={!isPhone} />
    case 'usage':
      // Its own form: a Bot's numbers open inside it.
      return <UsageSettings />
    case 'plugins':
      return <PluginsSettings />
  }
}

/** The Mac's window: the system's Settings tabs across the top. */
function SettingsWindow({ page }: { page: SettingsPage }) {
  const navigation = useShellNavigation()
  const worthDoing = useWorthDoingCount(useActiveGateway())
  return (
    <TabsPrimitive.Root value={page} onValueChange={(next) => navigation.openSettings(next)} className="flex min-h-full flex-col">
      {/* Clear of the close button at the top right. */}
      <div className="sticky top-0 z-[5] flex justify-center border-b border-border bg-window px-14 pt-2.5 pb-1.5">
        <TabsPrimitive.List aria-label="Settings" className="flex gap-0.5">
          {settingsPages.map(({ id, title, icon: Icon }) => (
            <TabsPrimitive.Trigger
              key={id}
              value={id}
              className="flex min-w-[68px] cursor-pointer flex-col items-center gap-0.5 rounded-lg px-2 py-1.5 text-[11.5px] text-secondary-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=active]:bg-selection data-[state=active]:text-ink"
            >
              <span className="relative">
                <Icon aria-hidden="true" className="size-[19px]" strokeWidth={1.75} />
                {id === 'gateway' && <WorthDoingMark count={worthDoing} className="absolute -top-0.5 -right-1" />}
              </span>
              {title}
            </TabsPrimitive.Trigger>
          ))}
        </TabsPrimitive.List>
      </div>
      {settingsPages.map(({ id }) => (
        <TabsPrimitive.Content key={id} value={id} className="mx-auto w-full max-w-[600px] flex-1 px-6 pt-5 pb-8 outline-none">
          {id === page && (id === 'usage' ? <div className="-mx-4">{content(id, false)}</div> : content(id, false))}
        </TabsPrimitive.Content>
      ))}
    </TabsPrimitive.Root>
  )
}

/** iPhone's Settings list. */
function PhoneList() {
  const app = useApp()
  const gateway = useActiveGateway()
  const navigation = useShellNavigation()
  const changeGateway = useGatewayChange()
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
                onClick={() => (inUse ? navigation.openSettings('gateway') : changeGateway(() => (saved.signedIn ? app.switchTo(saved.id) : app.addGateway())))}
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
            onClick={() => changeGateway(() => app.addGateway())}
            disabled={!app.canAddGateway}
            leading={
              <span className="grid size-11 shrink-0 place-items-center">
                <Plus aria-hidden="true" className="size-[18px]" />
              </span>
            }
          >
            <span className="text-ink">Add Gateway</span>
            {!app.canAddGateway && !app.isDemo && app.signedIn.length >= 2 && <span className="text-[14px] text-secondary-ink">Two gateways at most. Sign out of one first.</span>}
            {app.isDemo && <span className="text-[14px] text-secondary-ink">The demo’s gateways are made up.</span>}
          </PhoneRow>
          <PageRow page="usage" />
        </PhoneGroup>
        <PhoneGroup>
          <PageRow page="general" />
          <PageRow page="notifications" />
          <PageRow page="voice" />
          {appLock.state && <PageRow page="privacy" />}
          <PageRow page="plugins" />
        </PhoneGroup>
        <AboutSection />
      </div>
    </div>
  )
}

type ListState = { from?: string; fromList?: boolean } | null

/** A page pushed over the list, as iPhone's are: Back (the page's or the browser's) returns to it. */
function PageRow({ page }: { page: SettingsPage }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { title, icon: Icon } = settingsPages.find((item) => item.id === page)!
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
      <span className="text-ink">{title}</span>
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
      className="flex min-h-[52px] w-full cursor-pointer items-center gap-3.5 px-3 py-1.5 text-left text-[16px] outline-none hover:bg-selection focus-visible:bg-selection disabled:cursor-default disabled:opacity-60"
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
  const { title } = settingsPages.find((item) => item.id === page)!
  // Opened from somewhere else (a link, the sidebar's puzzle piece): Back shows the list in its place.
  const back = () => ((location.state as ListState)?.fromList ? navigate(-1) : navigation.openSettings(null))
  return (
    <div className="flex min-h-full flex-col bg-window">
      <PhoneHeader
        title={title}
        back={
          <button
            type="button"
            onClick={back}
            className="flex h-11 cursor-pointer items-center gap-0.5 rounded-full pr-3 pl-1 text-[16px] text-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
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
