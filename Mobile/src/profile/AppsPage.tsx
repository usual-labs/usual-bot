/** The Bot's apps: the MCP servers its profile uses, each with a switch, then the accounts it reaches through the Nous Portal. */
import { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { Connector, ConnectorList } from '@/model/apps/ConnectorList'
import { isFromPlugin, type MCPServer, serverLocation } from '@/model/apps/mcpServer'
import { type MCPServerList, serverStatus } from '@/model/apps/MCPServerList'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { watch } from '@/model/watch/watch'
import { confirm } from '../kit/dialogs'
import { RowButton, SwitchRow, unloaded } from '../kit/more'
import { BarButton, openSheet, useBar, usePages } from '../kit/pages'
import { Group, Note, PageScroll, Row } from '../kit/rows'
import { useTheme } from '../theme'
import { AddApp } from './AddApp'
import { AppPage } from './AppPage'
import { openSignInPage } from './signInPage'
import { isOnline, useBot } from './useBot'

const symbolFor = (server: MCPServer) => (isFromPlugin(server) ? 'puzzlepiece.extension' : server.url ? 'globe' : 'terminal')

export function AppsPage({ gateway, id, list: shared, connectors }: { gateway: GatewayModel; id: string; list: MCPServerList; connectors: ConnectorList | null }) {
  const list = useModel(shared)
  const name = useBot(gateway, id)?.name ?? 'the Bot'
  const pages = usePages()
  const online = isOnline(gateway)
  useEffect(() => {
    if (!online) return
    void shared.refresh()
    void connectors?.refresh()
  }, [shared, connectors, online])
  const open = (server: string) => pages.push({ title: server, name: 'app', render: (close) => <AppPage list={list} name={server} agentName={name} close={close} /> })
  const add = () =>
    openSheet({
      title: 'New App',
      name: 'new_app',
      render: (close) => (
        <AddApp
          list={list}
          connectorNames={new Map((connectors?.connectors ?? []).map((connector) => [connector.slug, connector.name]))}
          done={(signInNext) => {
            close()
            // One that wants signing in opens there next.
            if (signInNext) open(signInNext)
          }}
        />
      )
    })
  useBar({ headerRight: () => <BarButton symbol="plus" label="New App" disabled={list.phase !== 'ready'} onPress={add} /> })
  return (
    <PageScroll>
      {list.phase === 'ready' && list.needsApply && <Apply list={list} agentName={name} />}
      <Group title="Connected" footer={`Apps connect ${name} to other services through MCP servers on your gateway. Hermes runs them, and ${name} uses their tools in chat.`}>
        {unloaded(list, 'Loading apps…', () => list.refresh())}
        {list.phase === 'ready' && list.servers.length === 0 && <Note>{`No apps yet. Add one to give ${name} more tools.`}</Note>}
        {list.phase === 'ready' && list.servers.map((server) => <Server key={server.name} server={server} list={list} open={() => open(server.name)} />)}
        {list.notice && <Note>{list.notice}</Note>}
        {list.problem && <Note tone="danger">{list.problem}</Note>}
      </Group>
      {connectors && <Accounts list={connectors} agentName={name} />}
    </PageScroll>
  )
}

/** A change hasn't reached running chats yet; it can, for the open one. */
function Apply({ list, agentName }: { list: MCPServerList; agentName: string }) {
  const [isApplying, setApplying] = useState(false)
  const apply = async () => {
    setApplying(true)
    await list.applyNow()
    watch('apps.applied')
    setApplying(false)
  }
  return (
    <Group footer={list.canApplyNow ? `To use it in the open chat now, apply it. ${agentName}’s next reply costs more, since the whole conversation is sent again.` : undefined}>
      <Note tone="ink">{`Saved on the gateway. ${agentName} gets the change in its next session.`}</Note>
      {list.canApplyNow && <Row label="Apply to the Open Chat" tone="accent" isBusy={isApplying} disabled={isApplying} onPress={() => void apply()} />}
    </Group>
  )
}

function Server({ server, list, open }: { server: MCPServer; list: MCPServerList; open: () => void }) {
  const theme = useTheme()
  const status = serverStatus(list, server)
  const location = serverLocation(server)
  const detail = (
    <Text style={[styles.detail, { color: theme.secondary }]} numberOfLines={status.isProblem ? undefined : 2}>
      {location}
      {location && status.words ? ' · ' : ''}
      {status.words && <Text style={status.isProblem && { color: theme.danger }}>{status.words}</Text>}
    </Text>
  )
  if (isFromPlugin(server)) return <Row label={server.name} detail={detail} symbol={symbolFor(server)} value="Plugin" opens onPress={open} hint={`Comes with the ${server.plugin} plugin`} />
  return (
    <SwitchRow
      label={server.name}
      detail={detail}
      symbol={symbolFor(server)}
      isOn={server.enabled}
      onChange={(isOn) => {
        watch('app.switched', { on: isOn })
        void list.setEnabled(isOn, server)
      }}
      onPress={open}
      hint="Shows its tools and settings"
    />
  )
}

function Accounts({ list: shared, agentName }: { list: ConnectorList; agentName: string }) {
  const list = useModel(shared)
  if (list.phase === 'loading' || list.phase === 'unavailable') return null
  const footer = `These sign in through your Nous Portal account, which Hermes uses for ${agentName}. ${agentName} can also ask to connect one from the chat.`
  return (
    <Group title="Connected Accounts" footer={list.phase === 'ready' ? footer : undefined}>
      {unloaded(list, 'Loading accounts…', () => list.refresh())}
      {list.phase === 'ready' && list.connectors.length === 0 && <Note>No apps to connect yet.</Note>}
      {list.phase === 'ready' && list.connectors.map((connector) => <Account key={connector.slug} connector={connector} list={list} />)}
      {list.notice && <Note>{list.notice}</Note>}
      {list.problem && <Note tone="danger">{list.problem}</Note>}
    </Group>
  )
}

function Account({ connector, list }: { connector: Connector; list: ConnectorList }) {
  const theme = useTheme()
  const { name, slug, isConnected, statusReason, summary } = connector
  const connecting = list.connecting.get(slug)
  const isBad = connecting?.kind === 'failed' || (statusReason !== undefined && !isConnected)
  const status = connecting?.kind === 'starting' ? 'Getting the sign-in page…' : connecting?.kind === 'waiting' ? 'Waiting for you to finish signing in…' : connecting?.kind === 'failed' ? connecting.message : isConnected ? 'Connected' : (statusReason ?? summary)
  const disconnect = async () => {
    if (await confirm({ title: `Disconnect ${name}?`, message: 'The account is removed from your Nous Portal, so every Bot that uses it loses it.', action: 'Disconnect', destructive: true })) void list.disconnect(connector)
  }
  const isBusy = connecting?.kind === 'starting' || list.disconnecting.has(slug)
  const button = isBusy ? undefined : connecting?.kind === 'waiting' ? (
    <RowButton title="Stop" label={`Stop connecting ${name}`} onPress={() => void list.cancelConnecting(connector)} />
  ) : isConnected ? (
    <RowButton title="Disconnect" label={`Disconnect ${name}`} onPress={() => void disconnect()} />
  ) : (
    <RowButton title="Connect" label={`Connect ${name}`} onPress={() => void list.connect(connector, openSignInPage(list.isDemo))} />
  )
  return (
    <Row
      label={name}
      detail={
        status ? (
          <Text style={[styles.detail, { color: isBad ? theme.danger : theme.secondary }]} numberOfLines={isBad ? undefined : 2}>
            {status}
          </Text>
        ) : undefined
      }
      leading={
        <View style={[styles.letter, { backgroundColor: theme.selection }]}>
          <Text style={{ color: theme.ink, fontSize: 15, fontWeight: '600' }}>{name.charAt(0)}</Text>
        </View>
      }
      isBusy={isBusy}
      trailing={button}
    />
  )
}

const styles = StyleSheet.create({
  detail: { fontSize: 14, lineHeight: 19 },
  letter: { width: 29, height: 29, borderRadius: 8, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' }
})
