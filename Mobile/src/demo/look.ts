/**
 * `usualbot://look/<chat>?at=profile&item=12&theme=light&down=200&words=Hello`: opens the demo at a place, to
 * take a picture of a screen with nothing of yours on it and no finger. Only as the app opens, and only in
 * a build made for it: a developer's, or one with `EXPO_PUBLIC_LOOK=1`.
 */
import { Appearance, Linking } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import { showDemoUpdate } from '@/demo/updating'
import { composerState } from '@/features/composer/composerState'
import { type UpdateStep, updateSteps } from '@/model/checkup/updateWait'
import { watch } from '@/model/watch/watch'
import { scheme } from '../linkText'
import { pagesOpen } from '../kit/rows'
import { openNewMessage } from '../list/NewMessage'
import { openWaiting } from '../list/Waiting'
import { openChat, whenChatsAreUp } from '../navigation'
import { openProfile } from '../profile/BotProfile'
import { openRoomDetails } from '../rooms/RoomDetails'
import { openSettings, openSettingsPage, settingsPages } from '../settings/Settings'
import { testFlight } from '../testFlight'
import { openUpdate } from '../updates'
import { lookAtPage } from './lookPages'

export async function lookAsked(): Promise<URL | null> {
  if (!__DEV__ && process.env.EXPO_PUBLIC_LOOK !== '1') return null
  const link = await Linking.getInitialURL()
  return link?.startsWith(`${scheme}://look`) ? new URL(link) : null
}

export function look(app: AppModel, { pathname, searchParams }: URL) {
  const gateway = app.active!
  const chat = decodeURIComponent(pathname.slice(1))
  const at = searchParams.get('at')
  const item = searchParams.get('item')
  const theme = searchParams.get('theme')
  const down = Number(searchParams.get('down'))
  watch('demo.look', { at: at ?? 'chat' })
  // For this once: nothing keeps it.
  if (theme === 'light' || theme === 'dark') Appearance.setColorScheme(theme)
  if (down > 0) pagesOpen.at = { x: 0, y: down }
  // From the first frame, as after a real update.
  if (at !== null && at in updateSteps) return showDemoUpdate(gateway, at as UpdateStep)
  // A newer build in TestFlight: the list asks about it, and Settings has it.
  if (searchParams.has('testflight')) testFlight.showDemo()
  whenChatsAreUp(() => {
    if (chat) openChat(chat, gateway.contact(chat)?.name ?? '', item === null ? undefined : Number(item))
    // Over the chat, once it's there.
    setTimeout(() => {
      if (at === 'profile') openProfile(gateway, chat)
      else if (at === 'room') openRoomDetails(gateway, chat)
      else if (at === 'write') {
        gateway.drafts.entry(chat).setText(searchParams.get('words') ?? '')
        composerState(gateway.id, chat).requestFocus()
      }
      else if (at === 'settings') openSettings(() => {})
      else if (at === 'new') openNewMessage(gateway)
      else if (at === 'waiting') openWaiting(gateway)
      else if (at === 'update') openUpdate()
      else if (at !== null && at in settingsPages) openSettingsPage(at as keyof typeof settingsPages)
      else if (at !== null) lookAtPage(gateway, chat, at)
    }, 900)
  })
}
