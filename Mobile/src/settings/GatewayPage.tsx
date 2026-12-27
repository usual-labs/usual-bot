/** Settings › Gateway: what it is and what's worth doing there, what powers it, how it's connected, and Sign Out. */
import { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { GatewaySummary } from '@shared/api'
import { askHermes } from '@/features/askHermes/askHermes'
import { bringOverRequests } from '@/features/bringOver/BringOverFlow'
import { reportProblem } from '@/features/report/reportRequests'
import { connectionStatus } from '@/features/settings/connectionStatus'
import { summaryLine } from '@/features/settings/gateway/CheckupSections'
import { usePluginInstall } from '@/features/settings/PluginInstallControl'
import { gatewayName, signOutNote } from '@/features/sidebar/GatewayStatusButton'
import { displayAddress } from '@/gateway/errors'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { mainModelLabel } from '@/model/checkup/hermesUpdate'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { notificationChoices } from '@/model/notifications/choices'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'
import { connectionCode } from '@/model/report/errorCode'
import { modelSetup } from '@/model/setup/modelSetup'
import { stopwatch, watch } from '@/model/watch/watch'
import { confirm } from '../kit/dialogs'
import { Fact } from '../kit/more'
import { usePages } from '../kit/pages'
import { Busy, Group, Note, PageScroll, Row, TextRow, Toggle } from '../kit/rows'
import { useTheme } from '../theme'
import { CloudMachines } from './CloudMachines'
import { modelsPage } from './ModelsPage'
import { PluginsPage, useOldPlugin } from './PluginsPage'
import { WorthDoingRow } from './WorthDoing'

export function GatewayPage() {
  const app = useApp()
  const gateway = useActiveGateway()
  if (!gateway) return <PageScroll />
  const summary = app.activeGateway ?? gateway.summary
  return (
    <PageScroll key={gateway.id}>
      <Checkup gateway={gateway} summary={summary} />
      <SetUp gateway={gateway} />
      <CloudMachines app={app} />
      <Connection gateway={gateway} summary={summary} />
      <SignOut id={gateway.id} name={gatewayName(summary)} />
    </PageScroll>
  )
}

function Checkup({ gateway, summary }: { gateway: GatewayModel; summary: GatewaySummary }) {
  const theme = useTheme()
  const checkup = useModel(gatewayCheckup(gateway))
  const setup = useModel(modelSetup(gateway))
  const online = checkup.isOnline
  useEffect(() => {
    if (online && !checkup.hasChecked) void checkup.refresh()
  }, [checkup, online])
  // The Models and keys row says it, where Hermes has that page.
  const model = setup.phase.kind === 'unsupported' ? mainModelLabel(checkup.mainModel) : null
  const name = gatewayName(summary)
  const line = summaryLine(gateway, summary)
  const isChecked = online && checkup.hasChecked
  return (
    <>
      <View style={styles.heading} accessible accessibilityRole="header">
        <Text style={[styles.name, { color: theme.ink }]}>{name}</Text>
        {line && <Text style={[styles.line, { color: theme.secondary }]}>{line}</Text>}
      </View>
      {!online && (
        <Group title="Worth doing">
          <Note>Checks again when you’re back online.</Note>
        </Group>
      )}
      {online && !checkup.hasChecked && (
        <Group>
          <Busy label="Checking Hermes…" />
        </Group>
      )}
      {isChecked && model && (
        <Group title="Working">
          <Row label="Model" value={model} />
        </Group>
      )}
      {isChecked && checkup.worthDoing.length > 0 && (
        <Group title="Worth doing">
          {checkup.worthDoing.map((row) => (
            <WorthDoingRow key={row.kind} gateway={gateway} row={row} name={name} />
          ))}
        </Group>
      )}
    </>
  )
}

function SetUp({ gateway }: { gateway: GatewayModel }) {
  const { push } = usePages()
  const setup = useModel(modelSetup(gateway))
  const plugin = usePluginInstall(gateway, useOldPlugin(gateway))
  const online = gateway.linkState.kind === 'online'
  useEffect(() => {
    if (online) void setup.refresh()
  }, [setup, online])
  return (
    <>
      <Group title="Set up">
        {setup.phase.kind !== 'unsupported' && <Row label="Models and Keys" detail={setup.notWorking !== null ? 'Not working' : (setup.summary ?? undefined)} symbol="cpu" opens onPress={() => push(modelsPage(gateway))} hint="Choose what powers Hermes, sign in and add keys" />}
        <Row label="Plugins" detail={plugin.status?.text} symbol="puzzlepiece" opens onPress={() => push({ title: 'Plugins', name: 'plugins', render: () => <PluginsPage gateway={gateway} /> })} />
      </Group>
      <Group footer="Your main Bot sets up what Usual Bot has no screen for.">
        <Row label="Ask Hermes…" symbol="text.bubble" onPress={() => askHermes()} />
        <Row label="Bring Over Another Bot…" symbol="square.and.arrow.down" onPress={() => bringOverRequests.open()} hint="Brings Bots over from Grok Bot, OpenClaw and others" />
      </Group>
    </>
  )
}

function Connection({ gateway, summary }: { gateway: GatewayModel; summary: GatewaySummary }) {
  const app = useApp()
  const choices = useModel(notificationChoices)
  const online = gateway.linkState.kind === 'online'
  useEffect(() => {
    if (online) void gateway.loadDetails()
  }, [gateway, online])
  const { details, link } = gateway
  const notifies = choices.notifies(gateway.id)
  // A Hermes Cloud machine: its passes come from that gateway's Nous sign-in.
  const home = summary.cloudHome ? app.gateways.find(({ id }) => id === summary.cloudHome) : undefined
  const code = link && !gateway.isDemo && gateway.linkState.kind === 'offline' ? connectionCode(link.lastClose ?? null, link.hasNetwork) : null
  return (
    <Group title="Connection" footer={app.gateways.length > 1 ? 'Its name and notifications are for this iPhone only.' : undefined}>
      <NameRow summary={summary} />
      <Toggle label="Notifications" detail={notifies ? undefined : 'This gateway doesn’t notify this iPhone.'} isOn={notifies} onChange={(isOn) => choices.setNotifies(gateway.id, isOn)} />
      {notifies && app.gateways.length > 1 && gateway.plugin.isInstalled && !gateway.plugin.tagsGateway && <Note>Update the Usual Bot plugin on this gateway so its notifications open the right chat.</Note>}
      <Fact label="Address">{summary.address}</Fact>
      <Fact label="Status">{connectionStatus(gateway)}</Fact>
      {code && <Row label={code} detail="Report a Problem…" onPress={() => reportProblem(code)} speech={`Error code ${code}. Report a problem`} hint="Opens a report with this code, for you to read before sending" />}
      {details?.version && <Row label="Hermes" value={details.version} />}
      {details?.account && <Fact label="Signed in as">{details.account}</Fact>}
      {home && <Fact label="Signed in through">{gatewayName(home)}</Fact>}
    </Group>
  )
}

/** Kept when you leave the field. Empty goes back to its address. */
function NameRow({ summary }: { summary: GatewaySummary }) {
  const app = useApp()
  const [name, setName] = useState(summary.name)
  useEffect(() => setName(summary.name), [summary.name])
  const save = () => {
    const trimmed = name.trim()
    if (trimmed !== summary.name) void app.rename(summary.id, trimmed || new URL(summary.address).hostname)
  }
  return <TextRow label="Name" value={name} placeholder={displayAddress(summary.address)} onChangeText={setName} onBlur={save} returnKeyType="done" autoCapitalize="words" />
}

function SignOut({ id, name }: { id: string; name: string }) {
  const app = useApp()
  const signOut = async () => {
    if (!(await confirm({ title: `Sign out of ${name}?`, message: 'Only the trial on this iPhone signs out. Your real Usual Bot stays signed in.', action: 'Sign Out', destructive: true }))) return
    const ms = stopwatch()
    await app.signOut(id)
    watch('gateway.signed_out', { ms: ms(), ok: app.problem === null })
  }
  return (
    <Group footer={signOutNote}>
      <Row label="Sign Out" tone="danger" onPress={() => void signOut()} />
    </Group>
  )
}

const styles = StyleSheet.create({
  heading: { gap: 3, paddingHorizontal: 16 },
  name: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  line: { fontSize: 15, lineHeight: 20 }
})
