/**
 * Port of UsualUI/Settings/PluginsSettings.swift and PluginsRows.swift: one card with the Usual Bot
 * plugin, a Bot's browser and a Bot's computer, each with its status and at most one button. The
 * app installs and updates its own plugin; anything else goes to the main Bot as a goal through
 * Ask Hermes, never as commands to copy.
 *
 * The Mac opens this as a sheet from the sidebar's puzzle piece. The web has no sheet for it: it
 * replaces what was Settings › Plugins, which the same puzzle piece opens, so there is one place
 * for plugins rather than a sheet and a page that say different things.
 */
import { Globe, LoaderCircle, type LucideIcon, Monitor, Puzzle } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useReducer, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { askHermes } from '@/features/askHermes/askHermes'
import { SheetForm } from '@/features/profile/SheetForm'
import { SettingsActions, SettingsNote, SettingsSection } from '@/features/settings/parts'
import { PluginInstallButton, toneClass, usePluginInstall } from '@/features/settings/PluginInstallControl'
import { type BotProfile, PluginRequests, PluginSummary } from '@/features/settings/pluginsWords'
import { type Contact, profileOf } from '@/model/contact'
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
      void hub.screen(gateway, bot).refresh()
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
        <BrowserRow gateway={gateway} bots={bots} />
        <ComputerRow gateway={gateway} bots={bots} online={online} />
      </SettingsSection>
      <SettingsActions>
        <Button type="button" variant="outline" size="sm" disabled={!online} onClick={checkAgain}>
          Check Again
        </Button>
        {!online && <span className="text-[13px] text-secondary-ink">Checks again when you’re back online.</span>}
      </SettingsActions>
    </div>
  )
}

/**
 * A row of the card: an icon, a title, one short line, the status on the right, and at most one
 * button under the line. A screen reader reads the title, line and status together.
 */
function CardRow({ icon: Icon, title, line, status, action }: { icon: LucideIcon; title: string; line: ReactNode; status: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5 text-[14px]">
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
  const hub = useBotMedia(gateway, bots, 'browser')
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

/** Re-renders when any of `bots`' browsers or screens change. */
function useBotMedia(gateway: GatewayModel, bots: Contact[], kind: 'browser' | 'screen') {
  const hub = mediaHub(useApp())
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  const key = bots.map((bot) => bot.id).join('\n')
  useEffect(() => {
    const offs = bots.map((bot) => (kind === 'browser' ? hub.browser(gateway, bot) : hub.screen(gateway, bot)).subscribe(redraw))
    return () => offs.forEach((off) => off())
    // The same Bots give the same models: `key` says when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hub, gateway, key, kind])
  return hub
}

/** Who browses signed in as you. Set Up picks the Bots, and the main Bot gets the goal. */
function BrowserRow({ gateway, bots }: { gateway: GatewayModel; bots: Contact[] }) {
  const hub = useBotMedia(gateway, bots, 'browser')
  const [picks, setPicks] = useState(false)
  const browsers = bots.map((bot) => hub.browser(gateway, bot))
  const answers = browsers.map((browser) => browser.hasPlugin)
  // One Bot's answer settles it; until one answers, it isn't known.
  const plugin = answers.includes(true) ? true : answers.includes(false) ? false : null
  const summary = PluginSummary.browser(
    plugin,
    bots.filter((_, index) => browsers[index].isAvailable).map((bot) => bot.name),
    bots.length
  )
  let status: ReactNode
  switch (summary.kind) {
    case 'checking':
      status = <Checking />
      break
    case 'needsPlugin':
      status = <span className="text-secondary-ink">Needs the plugin</span>
      break
    case 'off':
      status = <span className="text-secondary-ink">Off</span>
      break
    case 'on':
      status = <span className="text-ink">{summary.names}</span>
      break
  }
  return (
    <>
      <CardRow
        icon={Globe}
        title="Bot’s Browser"
        line={<span className="text-secondary-ink">Watch a Bot browse, signed in as you.</span>}
        status={status}
        action={
          summary.kind === 'off' || summary.kind === 'on' ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setPicks(true)}>
              Set Up
            </Button>
          ) : undefined
        }
      />
      {picks && (
        <BrowserPicker
          choices={bots.map((bot, index) => ({ id: bot.id, bot: { name: bot.name, profile: profileOf(bot) }, isOn: browsers[index].isAvailable }))}
          close={() => setPicks(false)}
          ask={(message) => {
            setPicks(false)
            askHermes({ message })
          }}
        />
      )}
    </>
  )
}

interface BrowserChoice {
  id: string
  bot: BotProfile
  /** Browses with your real profile now. */
  isOn: boolean
}

/** "Who can browse signed in as you?": every Bot with a checkbox, the ones that do now checked. Ask Hermes is on once the choice differs from now. */
function BrowserPicker({ choices, close, ask }: { choices: BrowserChoice[]; close: () => void; ask: (message: string) => void }) {
  const [chosen, setChosen] = useState(() => new Set(choices.filter((choice) => choice.isOn).map((choice) => choice.id)))
  const turnsOn = choices.filter((choice) => !choice.isOn && chosen.has(choice.id)).map((choice) => choice.bot)
  const turnsOff = choices.filter((choice) => choice.isOn && !chosen.has(choice.id)).map((choice) => choice.bot)
  return (
    <SheetForm
      title="Who can browse signed in as you?"
      cancel={close}
      action={{ title: 'Ask Hermes', enabled: turnsOn.length > 0 || turnsOff.length > 0, perform: () => ask(PluginRequests.browser(turnsOn, turnsOff)) }}
    >
      <fieldset className="flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 text-[12.5px] font-medium text-secondary-ink">They get your browser’s sign-ins.</legend>
        <div className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {choices.map((choice) => (
            <label key={choice.id} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-[14px] text-ink">
              <Checkbox
                checked={chosen.has(choice.id)}
                aria-description={choice.isOn ? 'Browses signed in as you now' : undefined}
                onCheckedChange={(checked) =>
                  setChosen((current) => {
                    const next = new Set(current)
                    if (checked === true) next.add(choice.id)
                    else next.delete(choice.id)
                    return next
                  })
                }
              />
              <span className="min-w-0 flex-1">{choice.bot.name}</span>
              {choice.isOn && (
                <span aria-hidden="true" className="text-[13px] text-secondary-ink">
                  On
                </span>
              )}
            </label>
          ))}
        </div>
      </fieldset>
    </SheetForm>
  )
}

/** A Bot's computer, summed up from every Bot's `display.status`. Hermes provides it; Set Up asks the main Bot to install what it needs. */
function ComputerRow({ gateway, bots, online }: { gateway: GatewayModel; bots: Contact[]; online: boolean }) {
  const hub = useBotMedia(gateway, bots, 'screen')
  const summary = PluginSummary.computer(bots.map((bot) => ({ name: bot.name, status: hub.screen(gateway, bot).status })))
  let status: ReactNode
  switch (summary.kind) {
    case 'checking':
      status = <Checking />
      break
    case 'unsupported':
      status = <span className="text-secondary-ink">Not on this gateway</span>
      break
    case 'notInstalled':
      status = <span className="text-needs-you-ink">Not installed</span>
      break
    case 'ready':
      status = <span className="text-ink">{summary.names ? `Ready for ${summary.names}` : 'Ready'}</span>
      break
    case 'on':
      status = <span className="text-ink">On for {summary.names}</span>
      break
  }
  return (
    <CardRow
      icon={Monitor}
      title="Bot’s Computer"
      line={<span className="text-secondary-ink">{summary.kind === 'unsupported' ? 'Needs a Linux gateway or a Docker sandbox.' : 'A Linux desktop a Bot can use.'}</span>}
      status={status}
      action={
        summary.kind === 'notInstalled' ? (
          <Button type="button" variant="outline" size="sm" disabled={!online} onClick={() => askHermes({ message: PluginRequests.computer })}>
            Set Up
          </Button>
        ) : undefined
      }
    />
  )
}
