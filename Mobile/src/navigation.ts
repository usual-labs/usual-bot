import { createNavigationContainerRef, StackActions } from '@react-navigation/native'
import type { MessageRef } from '@/model/links/messageRef'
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
  const chat = routes.findLast((route) => route.name === 'Chat')
  if (chat && (chat.params as Chat).id === id) {
    // There already, and still the same visit, so its NEW line stays: what's over it goes. With no message to go to, it's to what's new.
    const params = { id, name, item, link, asked: item === undefined && !link ? Date.now() : (chat.params as Chat).asked }
    if (chat === routes.at(-1)) navigation.setParams(params)
    else navigation.dispatch(StackActions.popTo('Chat', params))
  } else if (routes.length === 1) navigation.navigate('Chat', { id, name, item, link })
  // From anywhere else it's over the list, and a sheet or another chat that was there goes.
  else navigation.reset({ index: 1, routes: [{ ...routes[0]! }, { name: 'Chat', params: { id, name, item, link } }] as never })
}

/** Back to the chat under the pages and sheets that came from it, as you left it; opened when it isn't there. */
export function returnToChat(id: string, name: string) {
  const under = areChatsUp() ? navigation.getRootState()!.routes.findLast((route) => route.name === 'Chat' && (route.params as Chat).id === id) : undefined
  if (under) navigation.dispatch(StackActions.popTo('Chat', under.params))
  else openChat(id, name)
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

/** The same on the screens that come next: another gateway's, just switched to. */
export function openChatNext(id: string, name: string, item?: number, link?: MessageRef) {
  waiting = { id, name, item, link }
}

/** The chat on screen, or under a sheet or a page that came from it. */
export function chatOnScreen(): string | null {
  const route = navigation.isReady() ? navigation.getRootState()?.routes.findLast(({ name }) => name === 'Chat' || name === 'Chats') : undefined
  return route?.name === 'Chat' ? (route.params as Chat).id : null
}

let next: (() => void) | null = null
/** Now, or once there are chats to show it over. */
export function whenChatsAreUp(show: () => void) {
  if (areChatsUp()) show()
  else next = show
}

export function screensReady() {
  if (waiting) openChat(waiting.id, waiting.name, waiting.item, waiting.link)
  const show = next
  next = null
  show?.()
}
