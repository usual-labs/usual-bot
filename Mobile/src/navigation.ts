import { createNavigationContainerRef } from '@react-navigation/native'
import type { Screens } from './screens'

/** For what opens a chat from outside the screens: a link, the share sheet. */
export const navigation = createNavigationContainerRef<Screens>()

let waiting: { id: string; name: string } | null = null

/** Now, or as soon as there are screens. */
export function openChat(id: string, name: string) {
  if (!navigation.isReady()) {
    waiting = { id, name }
    return
  }
  waiting = null
  const route = navigation.getCurrentRoute()
  if (route?.name === 'Chat' && (route.params as { id?: string }).id === id) return
  navigation.navigate('Chat', { id, name })
}

export function screensReady() {
  if (waiting) openChat(waiting.id, waiting.name)
}
