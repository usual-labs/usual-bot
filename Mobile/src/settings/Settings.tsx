/** Settings: the gateways, how the app looks and tells you things, what it is, and what's the trial's own. */
import { StyleSheet, View } from 'react-native'
import { independenceLine, userGuideURL } from '@/features/settings/About'
import { connectionStatus } from '@/features/settings/connectionStatus'
import { useWorthDoingCount } from '@/features/settings/gateway/WorthDoingRow'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import { reportProblem } from '@/features/report/reportRequests'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useActiveGateway, useApp } from '@/model/react'
import { native as notifications } from '../../modules/notification-answers'
import '../help/requests'
import { openSheet, type Page, usePages } from '../kit/pages'
import { Group, LinkRow, PageScroll, Row } from '../kit/rows'
import { navigation } from '../navigation'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { countedWords, openUpdate, screensFrom, useNewScreens } from '../updates'
import { GatewayPage } from './GatewayPage'
import { GeneralPage } from './GeneralPage'
import { NotificationsPage } from './NotificationsPage'
import { privacyPage } from './PrivacyPage'
import { UsagePage } from './UsagePage'
import { VoicePage } from './VoicePage'

const repository = 'https://github.com/usual-labs/usual-bot'

export function openSettings(onDemo: (shows: boolean) => void) {
  openSheet({ title: 'Settings', name: 'settings', render: (close) => <SettingsPage onDemo={onDemo} close={close} /> })
}

export const settingsPages: Record<'gateway' | 'usage' | 'general' | 'notifications' | 'voice' | 'privacy', Page> = {
  gateway: { title: 'Gateway', name: 'gateway', render: () => <GatewayPage /> },
  usage: { title: 'Usage', name: 'usage', render: () => <UsagePage /> },
  general: { title: 'General', name: 'general', render: () => <GeneralPage /> },
  notifications: { title: 'Notifications', name: 'notifications', render: () => <NotificationsPage /> },
  voice: { title: 'Voice', name: 'voice', render: () => <VoicePage /> },
  privacy: privacyPage
}

/** One of them alone. */
export const openSettingsPage = (page: keyof typeof settingsPages) => openSheet(settingsPages[page])

function SettingsPage({ onDemo, close }: { onDemo: (shows: boolean) => void; close: () => void }) {
  const hasUpdate = useNewScreens() !== null
  const app = useApp()
  const gateway = useActiveGateway()
  const { push } = usePages()
  const active = app.activeGateway
  const open = (page: keyof typeof settingsPages) => () => push(settingsPages[page])
  const go = (run: () => void) => () => {
    close()
    run()
  }
  const detail = (id: string, signedIn: boolean) => (id === active?.id && gateway ? connectionStatus(gateway) : !signedIn ? 'Signed out. Tap to sign in again.' : app.gatewaysWithNews.has(id) ? 'New notifications' : 'Tap to switch')
  return (
    <PageScroll>
      {app.isDemo && (
        <Group title="The demo" footer="Nothing here is real, and nothing is kept.">
          <Row label="Leave the Demo" tone="accent" onPress={go(() => onDemo(false))} />
        </Group>
      )}
      <Group footer={app.canAddGateway || app.isDemo ? undefined : 'Two gateways at most.'}>
        {app.gateways.map((saved) => {
          const isActive = saved.id === active?.id
          return (
            <Row
              key={saved.id}
              label={gatewayName(saved)}
              detail={detail(saved.id, saved.signedIn)}
              leading={<GatewayMark gateway={isActive ? gateway : null} hasNews={app.gatewaysWithNews.has(saved.id)} />}
              isOn={isActive && app.gateways.length > 1}
              opens={isActive}
              onPress={isActive ? open('gateway') : go(() => (saved.signedIn ? app.switchTo(saved.id) : app.addGateway()))}
            />
          )
        })}
        <Row label="Add Gateway" symbol="plus" disabled={!app.canAddGateway} onPress={go(() => app.addGateway())} />
        {gateway && <Row label="Usage" symbol="chart.bar" opens onPress={open('usage')} />}
      </Group>
      <Group>
        <Row label="General" symbol="gearshape" opens onPress={open('general')} />
        <Row label="Notifications" symbol="bell" opens onPress={open('notifications')} />
        <Row label="Voice" symbol="waveform" opens onPress={open('voice')} />
        <Row label="Privacy" symbol="hand.raised" opens onPress={open('privacy')} />
      </Group>
      <Group title="About Usual Bot" footer={independenceLine}>
        {hasUpdate && <Row label="Update Usual Bot" detail="A new version is ready" symbol="arrow.down.circle" onPress={go(openUpdate)} />}
        <LinkRow label="User Guide" symbol="book" href={userGuideURL} />
        <LinkRow label="Source Code" symbol="chevron.left.forwardslash.chevron.right" href={repository} />
        <LinkRow label="Licenses and Credits" symbol="doc.text" href={`${repository}#license`} />
        <Row label="Report a Problem" symbol="exclamationmark.bubble" onPress={() => reportProblem()} hint="Shows everything a report would include, for you to read before sending" />
      </Group>
      <Group title="The trial" footer={`${screensFrom().replace(/\.$/, '')}. ${countedWords}`.trim()}>
        <Row label="Trials" symbol="checklist" opens onPress={go(() => navigation.navigate('Trials'))} />
        {active && notifications && !app.isDemo && <Row label="Test a Notification" symbol="bell" opens onPress={go(() => navigation.navigate('NotificationTest'))} />}
        {!app.isDemo && <Row label="Look at the Demo" symbol="sparkles" onPress={go(() => onDemo(true))} />}
      </Group>
    </PageScroll>
  )
}

/** A gateway's picture: a dot for its link, or for something worth doing there or news. */
function GatewayMark({ gateway, hasNews }: { gateway: GatewayModel | null; hasNews: boolean }) {
  const theme = useTheme()
  const worthDoing = useWorthDoingCount(gateway)
  const link = gateway?.linkState.kind
  const color = link === 'offline' ? theme.danger : link === 'connecting' ? theme.needsYouInk : link === 'online' ? theme.online : null
  const dot = { ...styles.dot, borderColor: theme.group }
  return (
    <View style={[styles.mark, { backgroundColor: theme.selection }]} accessible={worthDoing > 0} accessibilityLabel={worthDoing > 0 ? 'Something is worth doing there' : undefined}>
      <Symbol name="server.rack" size={20} color={theme.ink} />
      {color && <View style={[dot, { backgroundColor: color, bottom: -1 }]} />}
      {(worthDoing > 0 || hasNews) && <View style={[dot, { backgroundColor: worthDoing > 0 ? theme.worthDoing : theme.accent, top: -1 }]} />}
    </View>
  )
}

const styles = StyleSheet.create({
  mark: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', right: -1, width: 13, height: 13, borderRadius: 6.5, borderWidth: 2 }
})
