/**
 * Port of UsualUI/Settings/GatewaySettings.swift, Settings › Gateway: the checkup (the gateway's
 * name and one line about it, what works, what's worth doing), its Hermes Cloud machines, then, as
 * SettingsView.swift's `connection` had it: the gateways to switch between and
 * Add Gateway (the Mac's; on a phone they head the Settings list, as on iPhone), then the gateway
 * in use: its name, whether it notifies this browser, its address, status, Hermes version and who
 * you're signed in as, and Sign Out.
 *
 * On the web the name is the deployment's, kept on our server for every browser; notifications
 * stay this browser's (Storage in docs/agents/web.md).
 */
import type { GatewaySummary } from '@shared/api'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { displayAddress } from '@/gateway/errors'
import { linkStatusText } from '@/gateway/linkStatus'
import { gatewayName, NewsDot, SignOutDialog, signOutNote } from '@/features/sidebar/GatewayStatusButton'
import { SettingsActions, SettingsNote, SettingsRow, SettingsSection, SettingsToggle, SettingsValue } from '@/features/settings/parts'
import { AddPhoneDialog } from '@/features/settings/gateway/AddPhoneDialog'
import { CheckupSections } from '@/features/settings/gateway/CheckupSections'
import { CloudMachinesSection } from '@/features/settings/gateway/CloudMachinesSection'
import { ErrorCodeLine } from '@/features/report/ErrorCodeLine'
import { connectionCode } from '@/model/report/errorCode'
import { GatewaySetupSections, GatewaySubpageView, useGatewaySubpage } from '@/features/setup/GatewaySetup'
import type { AppModel } from '@/model/AppModel'
import { HermesAppButton, useHermesApp } from '@/features/settings/HermesAppButton'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { notificationCenter } from '@/model/notifications/center'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'
import { isDesktop } from '@/lib/desktop'

/** What the gateway's status row says, as `connectionStatus` words it. */
export function connectionStatus(gateway: GatewayModel): string {
  const state = gateway.linkState
  if (state.kind === 'online') return gateway.details?.isHealthy === false ? 'Connected, some parts need attention' : 'Connected'
  if (state.kind === 'connecting') return 'Connecting…'
  return `Offline, retrying… ${linkStatusText(state)}`
}

export function ConnectionSettings({ showsGateways }: { showsGateways: boolean }) {
  const app = useApp()
  const gateway = useActiveGateway()
  const subpage = useGatewaySubpage()
  if (gateway && subpage.page) return <GatewaySubpageView page={subpage.page} gateway={gateway} backLabel="Gateway" close={() => subpage.open(null)} />
  if (!gateway) {
    return (
      <SettingsSection title="Gateway">
        <SettingsNote>You’re not connected to a gateway. Sign in from the main window.</SettingsNote>
      </SettingsSection>
    )
  }
  return (
    <div className="flex flex-col gap-6">
      <CheckupSections key={`checkup-${gateway.id}`} gateway={gateway} summary={app.activeGateway ?? gateway.summary} />
      <CloudMachinesSection app={app} />
      {showsGateways && <GatewayList app={app} />}
      <GatewaySetupSections gateway={gateway} open={subpage.open} />
      <GatewayDetails key={gateway.id} app={app} gateway={gateway} />
    </div>
  )
}

/**
 * Switching or adding a gateway from Settings stays in Settings, as the Mac's does. Settings then
 * forgets the page it was opened from, which was on the other gateway: closing it goes to the
 * gateway in use's chats instead of switching back.
 */
export function useGatewayChange(): (change: () => void) => void {
  const navigate = useNavigate()
  const location = useLocation()
  return (change) => {
    change()
    navigate(location.pathname + location.search, { replace: true, state: null })
  }
}

/** Each gateway, Switch on the one not in use, then Add Gateway. */
function GatewayList({ app }: { app: AppModel }) {
  const changeGateway = useGatewayChange()
  return (
    <SettingsSection title="Gateways" footer={!app.canAddGateway && !app.isDemo && app.signedIn.length >= 2 ? 'Two gateways at most. Sign out of one first.' : undefined}>
      {app.gateways.map((saved) => (
        <SettingsRow
          key={saved.id}
          label={
            <span className="flex items-center gap-1.5">
              <span className="truncate">{gatewayName(saved)}</span>
              {app.gatewaysWithNews.has(saved.id) && (
                <>
                  <NewsDot />
                  <span className="text-secondary-ink">New notifications</span>
                </>
              )}
            </span>
          }
        >
          {saved.id === app.active?.id ? (
            <span className="text-secondary-ink">In use</span>
          ) : saved.signedIn ? (
            <Button type="button" variant="outline" size="sm" onClick={() => changeGateway(() => app.switchTo(saved.id))}>
              Switch
            </Button>
          ) : (
            <Button type="button" variant="outline" size="sm" disabled={!app.canAddGateway} onClick={() => changeGateway(() => app.addGateway())}>
              Sign In
            </Button>
          )}
        </SettingsRow>
      ))}
      <SettingsActions>
        <Button type="button" variant="outline" size="sm" disabled={!app.canAddGateway} onClick={() => changeGateway(() => app.addGateway())}>
          Add Gateway
        </Button>
        {app.isDemo && <span className="text-[13px] text-secondary-ink">The demo’s gateways are made up.</span>}
      </SettingsActions>
    </SettingsSection>
  )
}

function GatewayDetails({ app, gateway }: { app: AppModel; gateway: GatewayModel }) {
  const center = useModel(notificationCenter(app))
  const device = useModel(center.device)
  const choices = useModel(center.choices)
  const [signingOut, setSigningOut] = useState(false)
  const [addsPhone, setAddsPhone] = useState(false)
  const hermesApp = useHermesApp()
  const summary: GatewaySummary = app.activeGateway ?? gateway.summary
  const link = gateway.link
  // A Hermes Cloud machine: its passes come from that gateway's Nous sign-in.
  const home = summary.cloudHome ? app.gateways.find((item) => item.id === summary.cloudHome) : undefined
  const online = gateway.linkState.kind === 'online'
  useEffect(() => {
    if (online) void gateway.loadDetails()
  }, [gateway, online])
  const notifies = choices.notifies(gateway.id)
  // Two gateways, and this one's plugin can't say which sent a notification.
  const needsUpdate = app.gateways.length > 1 && gateway.plugin.isInstalled && !gateway.plugin.tagsGateway

  return (
    <>
      <SettingsSection
        title="Connection"
        footer={app.gateways.length > 1 ? (isDesktop ? 'Its notifications are for this Mac only.' : 'Its name is the same in every browser that uses this Usual Bot server. Its notifications are for this browser only.') : undefined}
      >
        <NameRow app={app} summary={summary} />
        <SettingsToggle
          label="Notifications"
          checked={notifies}
          onChange={(on) => void (device ? (on ? device.turnOn() : device.turnOff()) : choices.setNotifies(gateway.id, on))}
          note={notifies ? undefined : isDesktop ? 'This gateway doesn’t notify this Mac.' : 'This gateway doesn’t notify this browser, here or with it closed.'}
        />
        {needsUpdate && notifies && <SettingsNote>Update the Usual Bot plugin so notifications open the right chat.</SettingsNote>}
        <SettingsValue label="Address">{summary.address}</SettingsValue>
        {/* The address (and name) as a code, so the iPhone needn't type it. */}
        <SettingsActions>
          <Button type="button" variant="outline" size="sm" onClick={() => setAddsPhone(true)}>
            Add iPhone
          </Button>
        </SettingsActions>
        <AddPhoneDialog gateway={summary} open={addsPhone} onOpenChange={setAddsPhone} />
        <SettingsValue label="Status">{connectionStatus(gateway)}</SettingsValue>
        {link && !gateway.isDemo && gateway.linkState.kind === 'offline' && <ErrorCodeLine className="px-3.5 py-2" code={connectionCode(link.lastClose ?? null, link.hasNetwork)} />}
        {gateway.details?.version && <SettingsValue label="Hermes version">{gateway.details.version}</SettingsValue>}
        {gateway.details?.account && <SettingsValue label="Signed in as">{gateway.details.account}</SettingsValue>}
        {home && <SettingsValue label="Signed in through">{gatewayName(home)}</SettingsValue>}
        {hermesApp && (
          <SettingsActions>
            <HermesAppButton />
          </SettingsActions>
        )}
      </SettingsSection>
      <SettingsSection title="Sign Out" footer={signOutNote}>
        <SettingsActions>
          <Button type="button" variant="destructive" size="sm" onClick={() => setSigningOut(true)}>
            Sign Out
          </Button>
        </SettingsActions>
        <SignOutDialog app={app} gatewayId={gateway.id} name={gatewayName(summary)} open={signingOut} onOpenChange={setSigningOut} />
      </SettingsSection>
    </>
  )
}

/** The gateway's name: saved when you leave the field or press Return. Empty goes back to its address. */
function NameRow({ app, summary }: { app: AppModel; summary: GatewaySummary }) {
  const [name, setName] = useState(summary.name)
  const host = displayAddress(summary.address)
  useEffect(() => setName(summary.name), [summary.name])
  const save = () => {
    const trimmed = name.trim()
    if (trimmed === summary.name) return
    // Our server keeps the old name for an empty one, so empty sends the address's.
    void app.rename(summary.id, trimmed || new URL(summary.address).hostname)
  }
  return (
    <SettingsRow label={<label htmlFor="gateway-name">Name</label>}>
      <Input
        id="gateway-name"
        className="h-8 max-w-[60%] border-none bg-transparent text-right shadow-none focus-visible:bg-selection"
        value={name}
        placeholder={host}
        onChange={(event) => setName(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            save()
            event.currentTarget.blur()
          } else if (event.key === 'Escape' && name !== summary.name) {
            // Esc puts the name back first; a second one closes Settings.
            event.stopPropagation()
            setName(summary.name)
          }
        }}
      />
    </SettingsRow>
  )
}
