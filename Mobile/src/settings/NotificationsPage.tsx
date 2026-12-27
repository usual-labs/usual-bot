/** Settings › Notifications: whether iOS shows them and what they're about. Each chat's own level is in `ChatLevels.tsx`. */
import { useEffect } from 'react'
import { Linking } from 'react-native'
import { notificationChoices } from '@/model/notifications/choices'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { Foot, Group, PageScroll, Row, Toggle } from '../kit/rows'
import { navigation } from '../navigation'
import { permission } from '../outside/permission'
import { every, push } from '../push/push'
import { ChatLevels } from './ChatLevels'

export function NotificationsPage() {
  const gateway = useActiveGateway()
  const choices = useModel(notificationChoices)
  const { state } = useModel(permission)
  const { bot } = useModel(push)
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
  const chooseBot = () => {
    // The sheet goes first: that screen is one of the app's own, under it.
    navigation.navigate('Chats', undefined, { pop: true })
    navigation.navigate('NotificationTest')
  }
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
      {gateway && !gateway.isDemo && bot !== every && (
        <Group footer="Until this app replaces Usual Bot, that one tells you about the rest, so nothing comes twice.">
          <Row label="Notifies about" value={bot ? (gateway.contact(bot)?.name ?? bot) : 'No Bot yet'} onPress={chooseBot} opens />
        </Group>
      )}
      <Group title="Alerts">
        {toggle('messages', 'Messages and replies')}
        {toggle('needsYou', 'When a Bot needs you')}
        {toggle('tasks', 'Finished background tasks')}
        {toggle('sound', 'Play a sound')}
        {toggle('previews', 'Show previews', 'What Bots say and ask for, in the notification.')}
      </Group>
      {gateway && <ChatLevels key={gateway.id} gateway={gateway} />}
      <Foot>Focus and system settings can also silence alerts.</Foot>
    </PageScroll>
  )
}
