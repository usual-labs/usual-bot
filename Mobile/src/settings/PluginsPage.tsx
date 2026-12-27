/** Settings › Gateway › Plugins: Usual Bot's own plugin, a Bot's browser and a Bot's computer, each with its state and at most one button. */
import { type ReactNode, useCallback, useEffect, useReducer, useState } from 'react'
import { ActivityIndicator } from 'react-native'
import { askHermes } from '@/features/askHermes/askHermes'
import { pluginInstaller } from '@/features/settings/pluginInstall'
import { usePluginInstall } from '@/features/settings/PluginInstallControl'
import { PluginRequests, PluginSummary } from '@/features/settings/pluginsWords'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { confirm } from '../kit/dialogs'
import { Form } from '../kit/Form'
import { RowButton, Said, type Tone } from '../kit/more'
import { openSheet } from '../kit/pages'
import { Foot, Group, PageScroll, Row } from '../kit/rows'
import { phoneHub } from '../screen/ways'
import { askToRestart } from './restart'
import { pluginQuestion } from './WorthDoing'

export function PluginsPage({ gateway }: { gateway: GatewayModel }) {
  const app = useApp()
  useModel(gateway)
  const hub = phoneHub(app)
  const bots = gateway.contacts.filter((contact) => contact.kind === 'agent').sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const ids = bots.map((bot) => bot.id).join('\n')
  const online = gateway.linkState.kind === 'online'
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
  }, [refresh, online, ids])
  return (
    <PageScroll>
      <Group footer={online ? undefined : <Foot>Checks again when you’re back online.</Foot>}>
        <PluginRow gateway={gateway} online={online} />
        <BrowserRow gateway={gateway} bots={bots} />
        <ComputerRow gateway={gateway} bots={bots} online={online} />
      </Group>
      <Group>
        <Row label="Check Again" tone="accent" disabled={!online} onPress={refresh} />
      </Group>
    </PageScroll>
  )
}

/** `status` is `null` while it's read. */
function PluginLine({ symbol, title, line, status, action }: { symbol: string; title: string; line: { text: string; tone: Tone }; status: { text: string; tone: Tone } | null; action?: ReactNode }) {
  return (
    <Row
      label={title}
      symbol={symbol}
      detail={
        <>
          <Said tone={line.tone}>{line.text}</Said>
          {status && <Said tone={status.tone === 'secondary' ? 'ink' : status.tone}>{status.text}</Said>}
        </>
      }
      trailing={status ? (action ?? <></>) : <ActivityIndicator accessibilityLabel="Checking" />}
    />
  )
}

/** An older plugin still serves a Bot's browser, so it isn't nothing. */
export function useOldPlugin(gateway: GatewayModel): boolean {
  const bots = gateway.contacts.filter((contact) => contact.kind === 'agent')
  const hub = useBotMedia(gateway, bots, 'browser')
  return bots.some((bot) => hub.browser(gateway, bot).usesOldPlugin)
}

function PluginRow({ gateway, online }: { gateway: GatewayModel; online: boolean }) {
  const { status, line, button, problem } = usePluginInstall(gateway, useOldPlugin(gateway))
  const install = async () => {
    if (!(await confirm(pluginQuestion(button === 'update')))) return
    watch('plugin.install', { update: button === 'update' })
    await pluginInstaller(gateway).install()
    watch('plugin.install_end', { how: pluginInstaller(gateway).phase })
  }
  const action =
    button === 'restart' ? (
      <RowButton title="Restart" label="Restart Hermes" disabled={!online} onPress={() => void askToRestart(gatewayCheckup(gateway))} />
    ) : button === 'askHermes' ? (
      <RowButton title="Ask Hermes" onPress={() => askHermes({ message: PluginRequests.installPlugin(problem) })} />
    ) : button ? (
      <RowButton title={button === 'update' ? 'Update' : 'Install'} label={`${button === 'update' ? 'Update' : 'Install'} the Usual Bot plugin`} disabled={!online} onPress={() => void install()} />
    ) : undefined
  return <PluginLine symbol="puzzlepiece" title="Usual Bot Plugin" line={line} status={status} action={action} />
}

/** Draws again when any of the Bots' browsers or computers change. */
function useBotMedia(gateway: GatewayModel, bots: Contact[], kind: 'browser' | 'screen') {
  const hub = phoneHub(useApp())
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  const key = bots.map((bot) => bot.id).join('\n')
  useEffect(() => {
    const stops = bots.map((bot) => (kind === 'browser' ? hub.browser(gateway, bot) : hub.screen(gateway, bot)).subscribe(redraw))
    return () => stops.forEach((stop) => stop())
    // The same Bots give the same models: `key` says when they change.
  }, [hub, gateway, key, kind])
  return hub
}

/** Who browses signed in as you. Set Up… picks the Bots, and the main Bot gets the goal. */
function BrowserRow({ gateway, bots }: { gateway: GatewayModel; bots: Contact[] }) {
  const hub = useBotMedia(gateway, bots, 'browser')
  const browsers = bots.map((bot) => hub.browser(gateway, bot))
  const answers = browsers.map((browser) => browser.hasPlugin)
  // One Bot's answer settles it; until one answers, it isn't known.
  const plugin = answers.includes(true) ? true : answers.includes(false) ? false : null
  const on = bots.filter((_, index) => browsers[index]!.isAvailable)
  const summary = PluginSummary.browser(plugin, on.map((bot) => bot.name), bots.length)
  const status = summary.kind === 'checking' ? null : { text: summary.kind === 'needsPlugin' ? 'Needs the plugin' : summary.kind === 'off' ? 'Off' : summary.names, tone: 'secondary' as const }
  const setUp = () => openSheet({ title: 'Who can browse signed in as you?', name: 'browser_bots', render: (close) => <BrowserBots bots={bots} on={new Set(on.map((bot) => bot.id))} close={close} /> })
  return <PluginLine symbol="globe" title="Bot’s Browser" line={{ text: 'Watch a Bot browse, signed in as you.', tone: 'secondary' }} status={status} action={summary.kind === 'off' || summary.kind === 'on' ? <RowButton title="Set Up…" label="Set up Bot’s Browser" onPress={setUp} /> : undefined} />
}

function BrowserBots({ bots, on, close }: { bots: Contact[]; on: Set<string>; close: () => void }) {
  const [chosen, setChosen] = useState(on)
  const named = (list: Contact[]) => list.map((bot) => ({ name: bot.name, profile: profileOf(bot) }))
  const [turnsOn, turnsOff] = [bots.filter((bot) => chosen.has(bot.id) && !on.has(bot.id)), bots.filter((bot) => on.has(bot.id) && !chosen.has(bot.id))]
  const toggle = (id: string) => setChosen((now) => (now.has(id) ? new Set([...now].filter((other) => other !== id)) : new Set([...now, id])))
  const send = () => {
    close()
    askHermes({ message: PluginRequests.browser(named(turnsOn), named(turnsOff)) })
  }
  return (
    <Form action={{ title: 'Ask', isEnabled: turnsOn.length + turnsOff.length > 0, run: send }}>
      <Group footer="They get your browser’s sign-ins. Your main Bot sets it up, and you see the message first.">
        {bots.map((bot) => (
          <Row key={bot.id} label={bot.name} detail={on.has(bot.id) ? 'On now' : undefined} isOn={chosen.has(bot.id)} onPress={() => toggle(bot.id)} />
        ))}
      </Group>
    </Form>
  )
}

/** Hermes provides it; Set Up… asks the main Bot to install what it needs. */
function ComputerRow({ gateway, bots, online }: { gateway: GatewayModel; bots: Contact[]; online: boolean }) {
  const hub = useBotMedia(gateway, bots, 'screen')
  const summary = PluginSummary.computer(bots.map((bot) => ({ name: bot.name, status: hub.screen(gateway, bot).status })))
  const words: Record<Exclude<typeof summary.kind, 'checking'>, string> = {
    unsupported: 'Not on this gateway',
    notInstalled: 'Not installed',
    ready: summary.kind === 'ready' && summary.names ? `Ready for ${summary.names}` : 'Ready',
    on: summary.kind === 'on' ? `On for ${summary.names}` : 'On'
  }
  return (
    <PluginLine
      symbol="desktopcomputer"
      title="Bot’s Computer"
      line={{ text: summary.kind === 'unsupported' ? 'Needs a Linux gateway or a Docker sandbox.' : 'A Linux desktop a Bot can use.', tone: 'secondary' }}
      status={summary.kind === 'checking' ? null : { text: words[summary.kind], tone: summary.kind === 'notInstalled' ? 'needsYou' : 'secondary' }}
      action={summary.kind === 'notInstalled' ? <RowButton title="Set Up…" label="Set up Bot’s Computer" disabled={!online} onPress={() => askHermes({ message: PluginRequests.computer })} /> : undefined}
    />
  )
}
