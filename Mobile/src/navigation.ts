import { createNavigationContainerRef } from '@react-navigation/native'
import type { Screens } from './screens'

/** For what opens a chat from outside the screens: a link, the share sheet. */
export const navigation = createNavigationContainerRef<Screens>()

/** The app's own screens are there, not only the ones to sign in on (`Connect.tsx`). */
export const areChatsUp = () => navigation.isReady() && navigation.getRootState()!.routeNames.includes('Chats')

type Chat = Screens['Chat']
let waiting: Chat | null = null

/** A Bot's chat or a room, at `item` when there's one to go to. Now, or as soon as there are screens. */
export function openChat(id: string, name: string, item?: number) {
  if (!areChatsUp()) {
    waiting = { id, name, item }
    return
  }
  waiting = null
  const { routes } = navigation.getRootState()!
  const top = routes.at(-1)!
  if (top.name === 'Chat' && (top.params as Chat).id === id) {
    if (item !== undefined) navigation.setParams({ item })
  } else if (routes.length === 1) navigation.navigate('Chat', { id, name, item })
  // From anywhere else it's over the list, and a sheet or another chat that was there goes.
  else navigation.reset({ index: 1, routes: [{ ...routes[0]! }, { name: 'Chat', params: { id, name, item } }] as never })
}

/** The Bot or room is gone: so is its chat. */
export function leaveChat(id: string) {
  if (navigation.isReady() && navigation.getRootState()!.routes.some((route) => route.name === 'Chat' && (route.params as Chat).id === id)) navigation.navigate('Chats', undefined, { pop: true })
}

export function screensReady() {
  if (waiting) openChat(waiting.id, waiting.name, waiting.item)
}
