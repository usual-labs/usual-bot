/** What opens the app at a place in it: its own links (Shortcuts, the share sheet) and a tapped notification. */
import { AppState, Linking } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import { watch } from '@/model/watch/watch'
import { native as notifications } from '../modules/notification-answers'
import { openChat } from './navigation'
import { takeShared } from './shared'

export function hearLinks(app: AppModel): () => void {
  const open = (link?: string | null) => {
    if (!link?.startsWith('usualbottrial://')) return
    const { hostname, searchParams } = new URL(link)
    watch('link.opened', { kind: hostname })
    if (hostname === 'share') void takeShared(app)
    const [chat, name] = [searchParams.get('chat'), searchParams.get('name')]
    if (hostname === 'chat' && chat && searchParams.get('gateway') === app.active?.id) openChat(chat, name ?? chat)
  }
  const tapped = async () => {
    const chat = await notifications?.takeTapped?.()
    if (!chat) return
    watch('notification.tapped', { here: chat.gateway === app.active?.id })
    if (chat.gateway === app.active?.id) openChat(chat.chat, chat.name)
  }
  void Linking.getInitialURL().then(open)
  void tapped()
  void takeShared(app)
  const listeners = [...(notifications ? [notifications.addListener('onTap', () => void tapped())] : []), Linking.addEventListener('url', ({ url }) => open(url)), AppState.addEventListener('change', (state) => state === 'active' && void takeShared(app))]
  return () => listeners.forEach((listener) => listener.remove())
}
