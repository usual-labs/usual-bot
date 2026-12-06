/**
 * Port of UsualUI/Settings/PluginsSettings.swift: Usual's gateway plugin and a Bot's computer, what
 * each needs on the gateway, and which Bots have them now. The Mac opens it as a sheet from the
 * sidebar's puzzle piece; here it's Settings › Plugins, which the same button opens.
 *
 * Install and Update go through Hermes's own installer, into every Bot, after you say yes to what
 * Hermes's check found; the commands, and Ask a Bot, are there for a gateway that refuses.
 */
import { Check, LoaderCircle, X } from 'lucide-react'
import { useCallback, useEffect, useReducer, useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useShellNavigation } from '@/features/shell/navigation'
import { SettingsActions, SettingsNote, SettingsRow, SettingsSection } from '@/features/settings/parts'
import { pluginInstaller } from '@/features/settings/pluginInstall'
import { SetupCommands, SetupMenu, SetupStep } from '@/features/settings/PluginSetupParts'
import { type Contact, profileOf, rosterOrder } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'
import { mediaHub } from '@/model/screen/mediaHub'
import type { DisplayStatus } from '@/model/screen/botScreen'

export function PluginsSettings() {
  const gateway = useActiveGateway()
  if (!gateway) {
    return (
      <SettingsSection title="Plugins">
        <SettingsNote>You’re not connected to a gateway. Sign in from the main window.</SettingsNote>
      </SettingsSection>
    )
  }
  return <GatewayPlugins key={gateway.id} gateway={gateway} />
}

function GatewayPlugins({ gateway }: { gateway: GatewayModel }) {
  const app = useApp()
  const navigation = useShellNavigation()
  const hub = mediaHub(app)
  const bots = gateway.contacts.filter((contact) => contact.kind === 'agent').sort(rosterOrder)
  const botIds = bots.map((bot) => bot.id).join('\n')
  const online = gateway.linkState.kind === 'online' || gateway.isDemo

  /** Opens `bot`'s chat with `message` in its box, unsent. */
  const ask = (bot: Contact, message: string) => {
    gateway.drafts.entry(bot.id).setText(message)
    navigation.openContact(bot.id)
  }

  const refresh = useCallback(() => {
    if (gateway.http && !gateway.isDemo) void gateway.plugin.refresh(gateway.http)
    for (const bot of gateway.contacts.filter((contact) => contact.kind === 'agent')) {
      void hub.browser(gateway, bot).refresh()
      void hub.screen(gateway, bot).refresh()
    }
  }, [gateway, hub])
  // Once each time the Bots or the link change: what's there may have too.
  useEffect(() => {
    if (online) refresh()
  }, [refresh, online, botIds])

  return (
    <div className="flex flex-col gap-6">
      <PluginSetup gateway={gateway} bots={bots} ask={ask} online={online} />
      <BrowserSetup gateway={gateway} bots={bots} ask={ask} />
      <ComputerSetup gateway={gateway} bots={bots} />
      <SettingsSection title="Check" footer="Ask a Bot opens its chat with the request typed in, for you to read and send. It runs the commands with its own terminal, so pick a Bot that runs on the gateway’s computer, not in a Docker or SSH sandbox.">
        <SettingsActions>
          <Button type="button" variant="outline" size="sm" disabled={!online} onClick={refresh}>
            Check Again
          </Button>
        </SettingsActions>
      </SettingsSection>
    </div>
  )
}

/** The `usual-bot` plugin: installed, out of date or missing, and installing it. */
function PluginSetup({ gateway, bots, ask, online }: { gateway: GatewayModel; bots: Contact[]; ask: (bot: Contact, message: string) => void; online: boolean }) {
  const plugin = useModel(gateway.plugin)
  const installer = useModel(pluginInstaller(gateway))
  const [confirming, setConfirming] = useState(false)
  const installing = installer.phase === 'installing'
  const update = plugin.needsUpdate
  const offers = plugin.phase === 'notInstalled' || update || installer.phase !== 'idle'
  const verb = update ? 'Update' : 'Install'
  const nameOf = (profile: string) => [...gateway.contacts, ...gateway.hiddenBots].find((contact) => contact.kind === 'agent' && profileOf(contact) === profile)?.name ?? profile

  return (
    <SettingsSection
      title="Usual Bot Plugin"
      footer="Tells your devices and browsers when a Bot replies, messages you or needs you, even with Usual Bot closed; lets you watch a Bot’s browser; and tells Bots in your Usual Bot chats that they’re talking through Usual Bot. It does nothing for your other apps’ chats. Each browser turns notifications on under Settings › Notifications."
    >
      <SettingsRow label="usual-bot plugin">
        <PluginStatusText gateway={gateway} installing={installing} />
      </SettingsRow>
      {offers && (
        <>
          {(plugin.phase === 'notInstalled' || update) && (
            <SettingsActions>
              <Button type="button" size="sm" disabled={installing || !online} onClick={() => setConfirming(true)}>
                {`${verb} in Every Bot…`}
              </Button>
              {!online && <span className="text-[13px] text-secondary-ink">Connect to your gateway to {verb.toLowerCase()} it.</span>}
            </SettingsActions>
          )}
          {installer.profiles.length > 0 && (
            <ul aria-label="Each Bot" className="flex flex-col px-3.5 py-1.5 text-[13px]">
              {installer.profiles.map((profile) => {
                const result = installer.resultFor(profile)
                const running = installing && !result && installer.results.length === installer.profiles.indexOf(profile)
                return (
                  <li key={profile} className="flex items-start gap-2 py-1">
                    <span aria-hidden="true" className="mt-0.5 size-4 shrink-0">
                      {running ? <LoaderCircle className="size-4 animate-spin text-secondary-ink" /> : result?.ok ? <Check className="size-4 text-online" /> : result ? <X className="size-4 text-danger" /> : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="text-ink">{nameOf(profile)}</span>{' '}
                      <span className={result && !result.ok ? 'text-danger' : 'text-secondary-ink'}>
                        {running ? 'Installing…' : result?.ok ? 'Installed' : result ? `Couldn’t install: ${result.problem}` : installer.phase === 'failed' ? 'Not tried' : 'Waiting'}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
          {installer.problem && installer.results.every((result) => result.ok) && (
            <SettingsNote tone="danger" role="alert">
              {installer.problem}
            </SettingsNote>
          )}
          {installer.phase === 'failed' && (
            <SettingsNote>Bots done before the one that failed keep the plugin. Fix what Hermes said, or use the commands below.</SettingsNote>
          )}
          {(plugin.phase === 'notInstalled' || update || installer.phase === 'failed') && (
            <SetupStep text="Or, on the computer your gateway runs on, install it, then restart the gateway:" command={SetupCommands.install} message={SetupCommands.askInstall} bots={bots} ask={ask} />
          )}
        </>
      )}
      {installer.needsRestart && (
        <SettingsNote tone="needsYou" role="status">
          Restart your gateway to finish: hermes gateway restart
        </SettingsNote>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent className="bg-floating shadow-float">
          <AlertDialogHeader>
            <AlertDialogTitle>{update ? 'Update the plugin in every Bot?' : 'Install the plugin in every Bot?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {`Hermes downloads it from Usual Bot’s GitHub and installs it into each of your Bots. Hermes checks plugins first and marks this one “caution”: it reads your browser’s version, and its notifications mention sudo when a Bot asks for the password. Choosing ${verb} accepts that.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void installer.install()}>{verb}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
}

function PluginStatusText({ gateway, installing }: { gateway: GatewayModel; installing: boolean }) {
  const plugin = gateway.plugin
  if (installing || plugin.phase === 'loading') return <LoaderCircle role="status" aria-label={installing ? 'Installing' : 'Checking'} className="size-4 animate-spin text-secondary-ink" />
  if (plugin.phase === 'notInstalled') return <span className="text-needs-you-ink">Not installed</span>
  if (plugin.phase === 'failed') return <span className="max-w-[60%] text-right text-danger">{plugin.failure}</span>
  if (plugin.needsUpdate) return <span className="text-needs-you-ink">Update available{plugin.pluginVersion ? ` (${plugin.pluginVersion} here)` : ''}</span>
  return <span className="text-secondary-ink">Installed{plugin.pluginVersion ? `, ${plugin.pluginVersion}` : ''}</span>
}

/** Each Bot, once the gateway has the plugin: ready to watch, or what's left to do for it. */
function BrowserSetup({ gateway, bots, ask }: { gateway: GatewayModel; bots: Contact[]; ask: (bot: Contact, message: string) => void }) {
  const hub = mediaHub(useApp())
  const browsers = bots.map((bot) => hub.browser(gateway, bot))
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  const key = bots.map((bot) => bot.id).join('\n')
  useEffect(() => {
    const offs = bots.map((bot) => hub.browser(gateway, bot).subscribe(redraw))
    return () => offs.forEach((off) => off())
    // The same Bots give the same browsers: `key` says when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hub, gateway, key])
  // One Bot's answer settles it; until one answers, it isn't known.
  const plugin = browsers.some((browser) => browser.hasPlugin === true) ? true : browsers.some((browser) => browser.hasPlugin === false) ? false : null
  return (
    <SettingsSection
      title="Bot’s Browser"
      footer="Lets you watch a Bot browse with a copy of your own browser profile, signed in where you are, in a browser with no window on the gateway. A Bot shows Ready once it browses with your real profile and its browser runs headless. Set Up turns that on for a Bot: it gets your signed-in browser, so only do it for Bots you trust with it."
    >
      {plugin === false ? (
        <SettingsNote>Needs the Usual Bot plugin, above.</SettingsNote>
      ) : (
        bots.map((bot) => <BrowserRow key={bot.id} gateway={gateway} bot={bot} bots={bots} ask={ask} known={plugin === true} />)
      )}
    </SettingsSection>
  )
}

function BrowserRow({ gateway, bot, bots, ask, known }: { gateway: GatewayModel; bot: Contact; bots: Contact[]; ask: (bot: Contact, message: string) => void; known: boolean }) {
  const browser = useModel(mediaHub(useApp()).browser(gateway, bot))
  const profile = profileOf(bot)
  return (
    <SettingsRow label={bot.name}>
      {!known ? (
        <LoaderCircle role="status" aria-label="Checking" className="size-4 animate-spin text-secondary-ink" />
      ) : browser.isAvailable ? (
        <span className="text-secondary-ink">Ready</span>
      ) : (
        <span className="flex items-center gap-2">
          <span className="text-secondary-ink">Off</span>
          <SetupMenu label={`Set up ${bot.name}’s browser`} command={SetupCommands.turnOnBrowser(profile)} message={SetupCommands.askTurnOnBrowser(profile, bot.name)} bots={bots} ask={ask} />
        </span>
      )}
    </SettingsRow>
  )
}

const computerGuide = 'https://github.com/usual-labs/usual-bot/blob/main/docs/guides/user-guide.md#a-bots-computer'

/** Each Bot's computer, as `display.status` reports it. Hermes sets it up; this says what's there. */
function ComputerSetup({ gateway, bots }: { gateway: GatewayModel; bots: Contact[] }) {
  return (
    <SettingsSection
      title="Bot’s Computer"
      footer={
        <span>
          A Linux desktop Hermes runs for a Bot, which you can watch and take over. Hermes gives a Bot one when the gateway runs on Linux with the desktop packages installed, or when the Bot’s terminal runs in a Docker or SSH sandbox whose image has them. Set it up in Hermes.{' '}
          <a className="underline" href={computerGuide} target="_blank" rel="noreferrer">
            How a Bot’s computer works
          </a>
        </span>
      }
    >
      {bots.map((bot) => (
        <ComputerRow key={bot.id} gateway={gateway} bot={bot} />
      ))}
    </SettingsSection>
  )
}

function ComputerRow({ gateway, bot }: { gateway: GatewayModel; bot: Contact }) {
  const screen = useModel(mediaHub(useApp()).screen(gateway, bot))
  return (
    <SettingsRow label={bot.name}>
      {screen.status ? <span className="text-secondary-ink">{describeComputer(screen.status)}</span> : <LoaderCircle role="status" aria-label="Checking" className="size-4 animate-spin text-secondary-ink" />}
    </SettingsRow>
  )
}

export function describeComputer(status: Pick<DisplayStatus, 'supported' | 'installed' | 'running'>): string {
  if (!status.supported) return 'Not on this gateway'
  if (!status.installed) return 'Desktop not installed'
  return status.running ? 'On' : 'Ready'
}
