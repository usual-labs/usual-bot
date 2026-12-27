import { createNavigationContainerRef } from '@react-navigation/native'
import type { MessageRef } from '@/features/shell/messageRef'
import type { GatewayFile, Screens } from './screens'

/** For what opens a chat from outside the screens: a link, the share sheet. */
export const navigation = createNavigationContainerRef<Screens>()

/** The app's own screens are there, not only the ones to sign in on (`Connect.tsx`). */
export const areChatsUp = () => navigation.isReady() && navigation.getRootState()!.routeNames.includes('Chats')

type Chat = Screens['Chat']
let waiting: Chat | null = null

/** A Bot's chat or a room, at the message to go to when there is one. Now, or as soon as there are screens. */
export function openChat(id: string, name: string, item?: number, link?: MessageRef) {
  if (!areChatsUp()) {
    waiting = { id, name, item, link }
    return
  }
  waiting = null
  const { routes } = navigation.getRootState()!
  const top = routes.at(-1)!
  if (top.name === 'Chat' && (top.params as Chat).id === id) {
    if (item !== undefined || link) navigation.setParams({ item, link })
  } else if (routes.length === 1) navigation.navigate('Chat', { id, name, item, link })
  // From anywhere else it's over the list, and a sheet or another chat that was there goes.
  else navigation.reset({ index: 1, routes: [{ ...routes[0]! }, { name: 'Chat', params: { id, name, item, link } }] as never })
}

/** A file on the gateway, on a screen of its own. */
export function openFile({ gatewayId, profile, sessionId }: Omit<GatewayFile, 'path'>, path: string) {
  if (navigation.isReady()) navigation.navigate('File', { path, gatewayId, profile, sessionId })
}

/** One that's on this phone already: made here, or got another way. */
export function openMadeFile(uri: string, name: string) {
  if (navigation.isReady()) navigation.navigate('File', { uri, name })
}

/** The Bot or room is gone: so is its chat. */
export function leaveChat(id: string) {
  if (navigation.isReady() && navigation.getRootState()!.routes.some((route) => route.name === 'Chat' && (route.params as Chat).id === id)) navigation.navigate('Chats', undefined, { pop: true })
}

export function screensReady() {
  if (waiting) openChat(waiting.id, waiting.name, waiting.item, waiting.link)
}
