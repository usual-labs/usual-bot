/** Settings › Gateway › Plugins: Usual Bot's own plugin, with its state and at most one button. */
import { type ReactNode, useCallback, useEffect, useReducer } from 'react'
import { ActivityIndicator } from 'react-native'
import { draftForMainBot } from '@/features/askHermes/draftForMainBot'
import { usePluginInstall } from '@/features/settings/PluginInstallControl'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { RowButton, Said, type Tone } from '../kit/more'
import { Foot, Group, PageScroll, Row } from '../kit/rows'
import { phoneHub } from '../screen/ways'
import { askToRestart } from './restart'

/** `after`: what Connect Apps shows below the plugins. */
export function PluginsPage({ gateway, after }: { gateway: GatewayModel; after?: ReactNode }) {
  const app = useApp()
  useModel(gateway)
  const hub = phoneHub(app)
  const ids = gateway.contacts
    .filter((contact) => contact.kind === 'agent')
    .map((bot) => bot.id)
    .join('\n')
  const online = gateway.linkState.kind === 'online'
  const refresh = useCallback(() => {
    if (gateway.http && !gateway.isDemo) void gateway.plugin.refresh(gateway.http)
    for (const bot of gateway.contacts.filter((contact) => contact.kind === 'agent')) {
      // An older plugin shows only in what a Bot's browser says (`useOldPlugin`).
      void hub.browser(gateway, bot).refresh()
    }
  }, [gateway, hub])
  // Once each time the Bots or the link change: what's there may have too.
  useEffect(() => {
    if (online) refresh()
  }, [refresh, online, ids])
  return (
    <PageScroll>
      <Group title="Plugins" footer={online ? undefined : <Foot>Checks again when you’re back online.</Foot>}>
        <PluginRow gateway={gateway} online={online} />
      </Group>
      <Group>
        <Row label="Check Again" tone="accent" disabled={!online} onPress={refresh} />
      </Group>
      {after}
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
  const hub = useBrowsers(gateway, bots)
  return bots.some((bot) => hub.browser(gateway, bot).usesOldPlugin)
}

function PluginRow({ gateway, online }: { gateway: GatewayModel; online: boolean }) {
  const { status, line, button, request } = usePluginInstall(gateway, useOldPlugin(gateway))
  const draft = () => {
    watch('plugin.drafted', { update: button === 'update' })
    draftForMainBot(gateway, request)
  }
  const action =
    button === 'restart' ? (
      <RowButton title="Restart" label="Restart Hermes" disabled={!online} onPress={() => void askToRestart(gatewayCheckup(gateway))} />
    ) : button ? (
      <RowButton title={button === 'update' ? 'Update' : 'Install'} label={`${button === 'update' ? 'Update' : 'Install'} the Usual Bot plugin`} disabled={!online} onPress={draft} />
    ) : undefined
  return <PluginLine symbol="puzzlepiece" title="Usual Bot Plugin" line={line} status={status} action={action} />
}

/** Draws again when any of the Bots' browsers change. */
function useBrowsers(gateway: GatewayModel, bots: Contact[]) {
  const hub = phoneHub(useApp())
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  const key = bots.map((bot) => bot.id).join('\n')
  useEffect(() => {
    const stops = bots.map((bot) => hub.browser(gateway, bot).subscribe(redraw))
    return () => stops.forEach((stop) => stop())
    // The same Bots give the same models: `key` says when they change.
  }, [hub, gateway, key])
  return hub
}
