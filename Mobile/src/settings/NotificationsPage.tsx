/** Settings › Notifications: whether iOS shows them, what they're about and which gateways send them. Each chat's own level is in `ChatLevels.tsx`. */
import { useEffect, useState } from 'react'
import { Linking } from 'react-native'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { notificationChoices } from '@/model/notifications/choices'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import { watch } from '@/model/watch/watch'
import { usePages } from '../kit/pages'
import { Foot, Group, Note, PageScroll, Row, Toggle } from '../kit/rows'
import { permission } from '../outside/permission'
import { push } from '../push/push'
import { ChatLevels } from './ChatLevels'
import { PluginsPage } from './PluginsPage'

export function NotificationsPage() {
  const app = useApp()
  const gateway = useActiveGateway()
  const choices = useModel(notificationChoices)
  const { state } = useModel(permission)
  useEffect(() => void permission.read(), [])
  const toggle = (choice: 'messages' | 'needsYou' | 'tasks' | 'sound' | 'previews', label: string, detail?: string) => (
    <Toggle
      label={label}
      detail={detail}
      isOn={choices.get(choice)}
      disabled={(choice === 'sound' || choice === 'previews') && !choices.anyEnabled}
      onChange={(isOn) => {
        watch('notifications.switch', { what: choice, on: isOn })
        choices.set(choice, isOn)
      }}
    />
  )
  return (
    <PageScroll>
      {state === 'denied' && (
        <Group>
          <Row label="Notifications are off" detail="Turn them on for Usual Bot in Settings." symbol="bell.slash" tone="needsYou" />
          <Row label="Open Settings" tone="accent" onPress={() => void Linking.openSettings()} />
        </Group>
      )}
      {state === 'notDetermined' && (
        <Group footer="iOS asks you once.">
          <Row label="Allow Notifications" tone="accent" onPress={() => void permission.ask()} />
        </Group>
      )}
      <Group title="Alerts">
        {toggle('messages', 'Messages and replies')}
        {toggle('needsYou', 'When a Bot needs you')}
        {toggle('tasks', 'Finished background tasks')}
        {toggle('sound', 'Play a sound')}
        {toggle('previews', 'Show previews', 'What Bots say and ask for, in the notification.')}
      </Group>
      {app.gateways.length > 0 && (
        <Group title="Notify me from" footer="Each gateway’s notifications are for this iPhone only.">
          {app.gateways.map((saved) => (
            <Toggle key={saved.id} label={gatewayName(saved)} isOn={choices.notifies(saved.id)} onChange={(isOn) => choices.setNotifies(saved.id, isOn)} />
          ))}
          {gateway && app.gateways.length > 1 && gateway.plugin.isInstalled && !gateway.plugin.tagsGateway && <Note>Update the Usual Bot plugin on {gatewayName(app.activeGateway ?? gateway.summary)} so its notifications open the right chat.</Note>}
        </Group>
      )}
      {gateway && !gateway.isDemo && <WhileClosed key={`push ${gateway.id}`} gateway={gateway} />}
      {gateway && <ChatLevels key={gateway.id} gateway={gateway} />}
      <Foot>Focus and system settings can also silence alerts.</Foot>
    </PageScroll>
  )
}

/** Whether the gateway reaches this phone with the app closed. */
function WhileClosed({ gateway }: { gateway: GatewayModel }) {
  const { push: open } = usePages()
  const plugin = useModel(gateway.plugin)
  const { phase, problem, isAvailable } = useModel(push)
  const [said, setSaid] = useState<string | null>(null)
  const notifies = useModel(notificationChoices).notifies(gateway.id)
  if (!isAvailable || plugin.phase === 'loading' || plugin.phase === 'failed') return null
  const test = async () => {
    setSaid(null)
    await push.test().then(
      () => setSaid('Sent. It should arrive in a moment.'),
      (error: unknown) => setSaid(error instanceof Error ? error.message : String(error))
    )
  }
  if (!notifies) return <Foot>This gateway’s notifications are off above.</Foot>
  if (plugin.phase === 'notInstalled')
    return (
      <Group title="While the App Is Closed">
        <Row label="Needs the Usual Bot plugin" detail="Without it, notifications come only while the app runs." symbol="puzzlepiece" opens onPress={() => open({ title: 'Plugins', name: 'plugins', render: () => <PluginsPage gateway={gateway} /> })} />
      </Group>
    )
  return (
    <Group title="While the App Is Closed" footer="Only this iPhone can read them. Usual and Apple just pass them on.">
      <Row label="This iPhone" value={phase === 'on' ? 'Gets notifications' : phase === 'failed' ? 'Couldn’t sign up' : 'Signing up…'} />
      {phase === 'on' && <Row label="Send Test" tone="accent" onPress={() => void test()} />}
      {phase === 'failed' && <Row label="Try Again" tone="accent" onPress={() => push.tryAgain()} />}
      {problem && <Note tone="danger">{problem}</Note>}
      {said && <Note>{said}</Note>}
    </Group>
  )
}
