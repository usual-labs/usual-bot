/**
 * Settings: the gateways first (the one in use opens Gateway, another switches to it), then the pages in
 * the groups both apps share (`settingsMap.ts`).
 */
import { StyleSheet, View } from 'react-native'
import { connectionStatus } from '@/features/settings/connectionStatus'
import { useWorthDoingCount } from '@/features/settings/gateway/WorthDoingRow'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'
import { type SettingsPage, settingsGroups, settingsTitles } from '@/model/settings/settingsMap'
import '../help/requests'
import { openSheet, type Page, usePages } from '../kit/pages'
import { Group, PageScroll, Row } from '../kit/rows'
import { Symbol } from '../Symbol'
import { testFlight } from '../testFlight'
import { useTheme } from '../theme'
import { openUpdate, useNewScreens } from '../updates'
import { appsPage } from './AppsPage'
import { GatewayPage } from './GatewayPage'
import { GeneralPage } from './GeneralPage'
import { helpPage } from './HelpPage'
import { LabsPage } from './LabsPage'
import { NotificationsPage } from './NotificationsPage'
import { privacyPage } from './PrivacyPage'
import { storagePage } from './StoragePage'
import { UsagePage } from './UsagePage'
import { VoicePage } from './VoicePage'

export function openSettings(onDemo: (shows: boolean) => void) {
  openSheet({ title: 'Settings', name: 'settings', render: (close) => <SettingsPage onDemo={onDemo} close={close} /> })
}

export const settingsPages: Record<SettingsPage, Page> = {
  general: { title: settingsTitles.general, name: 'general', render: () => <GeneralPage /> },
  notifications: { title: settingsTitles.notifications, name: 'notifications', render: () => <NotificationsPage /> },
  voice: { title: settingsTitles.voice, name: 'voice', render: () => <VoicePage /> },
  privacy: privacyPage,
  labs: { title: settingsTitles.labs, name: 'labs', render: () => <LabsPage /> },
  gateway: { title: settingsTitles.gateway, name: 'gateway', render: () => <GatewayPage /> },
  usage: { title: settingsTitles.usage, name: 'usage', render: () => <UsagePage /> },
  storage: storagePage,
  apps: appsPage,
  help: helpPage
}

const symbols: Record<SettingsPage, string> = {
  general: 'gearshape',
  notifications: 'bell',
  voice: 'waveform',
  privacy: 'hand.raised',
  labs: 'flask',
  gateway: 'server.rack',
  usage: 'chart.bar',
  storage: 'internaldrive',
  apps: 'puzzlepiece',
  help: 'questionmark.circle'
}

/** One of them alone. */
export const openSettingsPage = (page: SettingsPage) => openSheet(settingsPages[page])

function SettingsPage({ onDemo, close }: { onDemo: (shows: boolean) => void; close: () => void }) {
  const hasNewScreens = useNewScreens() !== null
  const hasUpdate = useModel(testFlight).newer !== null || hasNewScreens
  const app = useApp()
  const gateway = useActiveGateway()
  const { push } = usePages()
  const active = app.activeGateway
  const go = (run: () => void) => () => {
    close()
    run()
  }
  const detail = (id: string, signedIn: boolean) => (id === active?.id && gateway ? connectionStatus(gateway) : !signedIn ? 'Signed out. Tap to sign in again.' : app.gatewaysWithNews.has(id) ? 'New notifications' : 'Tap to switch')
  // A page about the gateway in use needs one. Gateway itself heads the list, as the gateway's row.
  const shown = (page: SettingsPage) => page !== 'gateway' && (gateway !== null || page !== 'usage')
  return (
    <PageScroll>
      {app.isDemo && (
        <Group title="The demo" footer="Nothing here is real, and nothing is kept.">
          <Row label="Leave the Demo" tone="accent" onPress={go(() => onDemo(false))} />
        </Group>
      )}
      {hasUpdate && (
        <Group>
          <Row label="Update Usual Bot" detail={hasNewScreens ? 'A new version is ready' : 'A new version is in TestFlight'} symbol="arrow.down.circle" onPress={go(openUpdate)} />
        </Group>
      )}
      <Group>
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
              onPress={isActive ? () => push(settingsPages.gateway) : go(() => (saved.signedIn ? app.switchTo(saved.id) : app.addGateway()))}
            />
          )
        })}
        <Row label="Add Gateway" symbol="plus" disabled={!app.canAddGateway} onPress={go(() => app.addGateway())} />
      </Group>
      {settingsGroups.map(({ group, pages }) => {
        const rows = pages.filter(shown)
        return rows.length ? (
          <Group key={group}>
            {rows.map((page) => (
              <Row key={page} label={settingsTitles[page]} symbol={symbols[page]} opens onPress={() => push(settingsPages[page])} />
            ))}
          </Group>
        ) : null
      })}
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
