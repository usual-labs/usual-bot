/** Settings › Notifications: whether iOS shows them and what they're about. Each chat's own level is in `ChatLevels.tsx`. */
import { useEffect, useState } from 'react'
import { AppState, Linking } from 'react-native'
import { notificationChoices } from '@/model/notifications/choices'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { native } from '../../modules/notification-answers'
import { Foot, Group, PageScroll, Row, Toggle } from '../kit/rows'
import { ChatLevels } from './ChatLevels'

export function NotificationsPage() {
  const gateway = useActiveGateway()
  const choices = useModel(notificationChoices)
  const { permission, allow } = usePermission()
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
      {permission === 'denied' && (
        <Group>
          <Row label="Notifications are off" detail="Turn them on for Usual Bot in Settings." symbol="bell.slash" tone="needsYou" />
          <Row label="Open Settings" tone="accent" onPress={() => void Linking.openSettings()} />
        </Group>
      )}
      {permission === 'notDetermined' && (
        <Group footer="iOS asks you once.">
          <Row label="Allow Notifications" tone="accent" onPress={() => void allow()} />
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

/** iOS's own answer, read again when you come back from its Settings. */
function usePermission() {
  const [permission, setPermission] = useState<'notDetermined' | 'denied' | 'authorized' | null>(null)
  useEffect(() => {
    const read = () => void native?.permission().then(setPermission)
    read()
    const listener = AppState.addEventListener('change', (state) => state === 'active' && read())
    return () => listener.remove()
  }, [])
  const allow = async () => {
    const isOn = await native?.allow()
    watch('notifications.asked', { ok: isOn })
    if (native) setPermission(await native.permission())
  }
  return { permission, allow }
}
