/**
 * The checkup (the gateway's name and one line about it, what works, what's worth doing), its Hermes Cloud
 * machines, then the gateways to switch between and Add Gateway (on a narrow page they head the Settings
 * list), then the gateway in use: its name, its address, status, Hermes version and who you're signed in
 * as, and Sign Out. Whether it notifies this app is in Notifications.
 *
 * The name is kept with the sign-in, on our server.
 */
import type { GatewaySummary } from '@shared/api'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { displayAddress } from '@/gateway/errors'
import { gatewayName, NewsDot, SignOutDialog, signOutNote } from '@/features/sidebar/GatewayStatusButton'
import { SettingsActions, SettingsNote, SettingsRow, SettingsSection, SettingsValue } from '@/features/settings/parts'
import { connectionStatus } from '@/features/settings/connectionStatus'
import { AddPhoneDialog } from '@/features/settings/gateway/AddPhoneDialog'
import { CheckupSections } from '@/features/settings/gateway/CheckupSections'
import { CloudMachinesSection } from '@/features/settings/gateway/CloudMachinesSection'
import { ErrorCodeLine } from '@/features/report/ErrorCodeLine'
import { connectionCode } from '@/model/report/errorCode'
import { askHermes } from '@/features/askHermes/askHermes'
import { bringOverRequests } from '@/features/bringOver/BringOverFlow'
import type { AppModel } from '@/model/AppModel'
import { HermesAppButton, useHermesApp } from '@/features/settings/HermesAppButton'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useActiveGateway, useApp } from '@/model/react'

export function ConnectionSettings({ showsGateways }: { showsGateways: boolean }) {
  const app = useApp()
  const gateway = useActiveGateway()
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
      {/* The Mac's sidebar has Ask Hermes, and File has Bring Over; a phone has them here. */}
      {!showsGateways && <AskHermesSection />}
      <GatewayDetails key={gateway.id} app={app} gateway={gateway} />
    </div>
  )
}

/** Each gateway, Switch on the one not in use, then Add Gateway. Settings stays open; `closeSettings` minds where it was opened from. */
function GatewayList({ app }: { app: AppModel }) {
  return (
    <SettingsSection title="Gateways">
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
            <Button type="button" variant="outline" size="sm" onClick={() => app.switchTo(saved.id)}>
              Switch
            </Button>
          ) : (
            <Button type="button" variant="outline" size="sm" disabled={!app.canAddGateway} onClick={() => app.addGateway()}>
              Sign In
            </Button>
          )}
        </SettingsRow>
      ))}
      <SettingsActions>
        <Button type="button" variant="outline" size="sm" disabled={!app.canAddGateway} onClick={() => app.addGateway()}>
          Add Gateway
        </Button>
        {app.isDemo && <span className="text-[13px] text-secondary-ink">The demo’s gateways are made up.</span>}
      </SettingsActions>
    </SettingsSection>
  )
}

function GatewayDetails({ app, gateway }: { app: AppModel; gateway: GatewayModel }) {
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

  return (
    <>
      <SettingsSection title="Connection">
        <NameRow app={app} summary={summary} />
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

const actionRow = 'flex min-h-11 w-full cursor-pointer items-center px-3.5 py-2 text-left text-[14px] text-ink outline-none hover:bg-selection focus-visible:bg-selection'

function AskHermesSection() {
  return (
    <SettingsSection title="Ask Hermes" footer="Your main Bot sets up what Usual Bot has no screen for, and brings Bots over with Hermes’s importer.">
      <button type="button" className={actionRow} onClick={() => askHermes()}>
        Ask Hermes
      </button>
      <button type="button" className={actionRow} onClick={() => bringOverRequests.open()} aria-description="Brings Bots over from Grok Bot, OpenClaw and others">
        Bring Over Another Bot
      </button>
    </SettingsSection>
  )
}
