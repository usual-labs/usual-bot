/**
 * The Usual Bot plugin, with its status and at most one button. What the button wants done goes in the main
 * Bot's message box as a goal, never as commands to copy. Only a restart is the app's. A Bot's computer and
 * browser are set up from the Bot's own chat (`setUpAsk.ts`).
 *
 * The Mac opens this as a sheet from the sidebar's puzzle piece. The web has no sheet for it: it
 * replaces what was Settings › Plugins, which the same puzzle piece opens, so there is one place
 * for plugins rather than a sheet and a page that say different things.
 */
import { LoaderCircle, type LucideIcon, Puzzle } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useReducer } from 'react'
import { Button } from '@/components/ui/button'
import { SettingsActions, SettingsNote, SettingsSection } from '@/features/settings/parts'
import { PluginInstallButton, toneClass, usePluginInstall } from '@/features/settings/PluginInstallControl'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'
import { mediaHub } from '@/model/screen/mediaHub'

export function PluginsSettings() {
  const gateway = useActiveGateway()
  if (!gateway) {
    return (
      <SettingsSection title="Plugins">
        <SettingsNote>You’re not connected to Hermes. Sign in from the main window.</SettingsNote>
      </SettingsSection>
    )
  }
  return <GatewayPlugins key={gateway.id} gateway={gateway} />
}

function GatewayPlugins({ gateway }: { gateway: GatewayModel }) {
  const app = useApp()
  useModel(gateway)
  const hub = mediaHub(app)
  const bots = gateway.contacts.filter((contact) => contact.kind === 'agent').sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const botIds = bots.map((bot) => bot.id).join('\n')
  const online = gateway.linkState.kind === 'online'
  const [checks, checkAgain] = useReducer((count: number) => count + 1, 0)

  const refresh = useCallback(() => {
    if (gateway.http && !gateway.isDemo) void gateway.plugin.refresh(gateway.http)
    for (const bot of gateway.contacts.filter((contact) => contact.kind === 'agent')) {
      void hub.browser(gateway, bot).refresh()
    }
  }, [gateway, hub])
  // Once each time the Bots or the link change, and on Check Again: what's there may have too.
  useEffect(() => {
    if (online) refresh()
  }, [refresh, online, botIds, checks])

  return (
    <div className="flex flex-col gap-6">
      <SettingsSection title="Plugins">
        <PluginRow gateway={gateway} bots={bots} online={online} />
        <SettingsActions>
          <Button type="button" variant="outline" size="sm" disabled={!online} onClick={checkAgain}>
            Check Again
          </Button>
          {!online && <span className="text-[13px] text-secondary-ink">Checks again when you’re back online.</span>}
        </SettingsActions>
      </SettingsSection>
    </div>
  )
}

/**
 * A row of the card: an icon, a title, one short line, the status on the right, and at most one
 * button under the line. A screen reader reads the title, line and status together.
 */
function CardRow({ icon: Icon, title, line, status, action }: { icon: LucideIcon; title: string; line: ReactNode; status: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5 text-[13px]">
      <Icon aria-hidden="true" className="size-[18px] shrink-0 self-start text-secondary-ink" style={{ marginTop: 2 }} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-col gap-0.5">
          <span className="text-ink">{title}</span>
          <span className="line-clamp-2 text-[13px] leading-snug">{line}</span>
        </div>
        {action && <div className="flex">{action}</div>}
      </div>
      <div className="max-w-[40%] shrink-0 text-right text-[13px]">{status}</div>
    </div>
  )
}

function Checking() {
  return <LoaderCircle role="status" aria-label="Checking" className="ml-auto size-4 animate-spin text-secondary-ink" />
}

/** The `usual-bot` plugin: Installed, Update available, Not installed, or Hermes's error. */
function PluginRow({ gateway, bots, online }: { gateway: GatewayModel; bots: Contact[]; online: boolean }) {
  const hub = useBrowsers(gateway, bots)
  const state = usePluginInstall(
    gateway,
    bots.some((bot) => hub.browser(gateway, bot).usesOldPlugin)
  )
  return (
    <CardRow
      icon={Puzzle}
      title="Usual Bot plugin"
      line={
        <span className={toneClass[state.line.tone]} title={state.problem ?? undefined}>
          {state.line.text}
        </span>
      }
      status={state.status ? <span className={toneClass[state.status.tone]}>{state.status.text}</span> : <Checking />}
      action={state.button ? <PluginInstallButton gateway={gateway} state={state} online={online} /> : undefined}
    />
  )
}

/** Re-renders when any of `bots`' browsers change. */
function useBrowsers(gateway: GatewayModel, bots: Contact[]) {
  const hub = mediaHub(useApp())
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  const key = bots.map((bot) => bot.id).join('\n')
  useEffect(() => {
    const offs = bots.map((bot) => hub.browser(gateway, bot).subscribe(redraw))
    return () => offs.forEach((off) => off())
    // The same Bots give the same models: `key` says when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hub, gateway, key])
  return hub
}
