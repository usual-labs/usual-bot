/** Settings: the gateways, how the app looks and tells you things, and what's the trial's own. */
import { displayAddress } from '@/gateway/errors'
import { linkStatusText } from '@/gateway/linkStatus'
import { useActiveGateway, useApp } from '@/model/react'
import { native as notifications } from '../../modules/notification-answers'
import { confirm } from '../kit/dialogs'
import { openSheet } from '../kit/pages'
import { Group, PageScroll, Row } from '../kit/rows'
import { navigation } from '../navigation'
import { phoneAccess } from '../phone/access'
import { tailscale } from '../phone/tailnet'
import { screensFrom } from '../updates'

export function openSettings(onDemo: (shows: boolean) => void) {
  openSheet({ title: 'Settings', name: 'settings', render: (close) => <SettingsPage onDemo={onDemo} close={close} /> })
}

function SettingsPage({ onDemo, close }: { onDemo: (shows: boolean) => void; close: () => void }) {
  const app = useApp()
  const gateway = useActiveGateway()
  const active = app.activeGateway
  const go = (run: () => void) => () => {
    close()
    run()
  }
  const show = (screen: 'Trials' | 'NotificationTest' | 'Tailscale' | 'PhoneAccess') => go(() => navigation.navigate(screen))
  const signOut = async () => {
    if (active && (await confirm({ title: `Sign out of ${active.name}?`, message: 'Only the trial on this iPhone signs out. Your real Usual Bot stays signed in.', action: 'Sign Out', destructive: true }))) go(() => void app.signOut(active.id))()
  }
  return (
    <PageScroll>
      {app.isDemo ? (
        <Group title="Gateway" footer="Nothing here is real, and nothing is kept.">
          <Row label="The demo" detail="Made-up Bots and chats" symbol="sparkles" />
          <Row label="Leave the Demo" tone="accent" onPress={go(() => onDemo(false))} />
        </Group>
      ) : (
        <Group title="Gateways">
          {app.signedIn.map(({ id, name, address }) => (
            <Row key={id} label={name || displayAddress(address)} detail={id === active?.id && gateway ? linkStatusText(gateway.linkState) : displayAddress(address)} isOn={id === active?.id} symbol="server.rack" onPress={id === active?.id ? undefined : go(() => app.switchTo(id))} />
          ))}
          {app.canAddGateway && <Row label="Add a Gateway" symbol="plus" onPress={go(() => app.addGateway())} />}
        </Group>
      )}
      <Group title="On this iPhone">
        {active && phoneAccess.isAvailable && <Row label="What Bots Can Use" symbol="hand.raised" opens onPress={show('PhoneAccess')} />}
        {tailscale.isAvailable && !app.isDemo && <Row label="Tailscale" symbol="network" opens onPress={show('Tailscale')} />}
      </Group>
      <Group title="The trial" footer={screensFrom()}>
        <Row label="Trials" symbol="checklist" opens onPress={show('Trials')} />
        {active && notifications && !app.isDemo && <Row label="Test a Notification" symbol="bell" opens onPress={show('NotificationTest')} />}
        {!app.isDemo && <Row label="Look at the Demo" symbol="sparkles" onPress={go(() => onDemo(true))} />}
      </Group>
      {active && !app.isDemo && (
        <Group>
          <Row label="Sign Out" tone="danger" onPress={() => void signOut()} />
        </Group>
      )}
    </PageScroll>
  )
}
