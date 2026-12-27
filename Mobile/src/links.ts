/** The app's own links: a chat from Shortcuts, and the share sheet saying there's something to send. */
import { AppState, Linking } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import { watch } from '@/model/watch/watch'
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
  void Linking.getInitialURL().then(open)
  void takeShared(app)
  const listeners = [Linking.addEventListener('url', ({ url }) => open(url)), AppState.addEventListener('change', (state) => state === 'active' && void takeShared(app))]
  return () => listeners.forEach((listener) => listener.remove())
}
