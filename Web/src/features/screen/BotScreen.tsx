/**
 * Port of UsualUI/Screen/ScreenView.swift's `BotScreenWindow` and BrowserView.swift's
 * `BotBrowserWindow`: a Bot's computer or browser, for the place the shell gives it: a window of its
 * own in Usual Bot Desktop (no `onClose`: the window has a close button), else over the whole page. The models live in `mediaHub`, so closing
 * this and opening it again picks the same one up.
 */
import { useMemo } from 'react'
import { BrowserView } from '@/features/screen/BrowserView'
import { ComputerView } from '@/features/screen/ComputerView'
import { useModel } from '@/model/observable'
import { useApp, useGateway, useThread } from '@/model/react'
import { mediaHub } from '@/model/screen/mediaHub'
import { callThreadFor } from '@/model/voice/callThread'

export function BotScreen(props: { gatewayId: string; contactId: string; kind: 'computer' | 'browser'; onClose?: () => void }) {
  const { gatewayId, contactId, kind, onClose } = props
  const app = useApp()
  const gateway = useGateway(gatewayId)
  const contact = gateway?.contact(contactId) ?? null
  const hub = mediaHub(app)
  // The hub keeps one model per Bot, so a new contact object for the same Bot gives the same model.
  const screen = useModel(useMemo(() => (gateway && contact && kind === 'computer' ? hub.screen(gateway, contact) : null), [hub, gateway, contact, kind]))
  const browser = useModel(useMemo(() => (gateway && contact && kind === 'browser' ? hub.browser(gateway, contact) : null), [hub, gateway, contact, kind]))
  const chat = useThread(contactId)
  const thread = chat ? callThreadFor(chat) : null
  const isOnline = gateway?.linkState.isOnline ?? false

  if (!gateway || !contact) {
    return <p className="flex h-full items-center justify-center p-8 text-center text-[13px] text-secondary-ink">This Bot isn’t on the gateway anymore.</p>
  }
  return (
    <section aria-label={kind === 'computer' ? `${contact.name}’s Computer` : `${contact.name}’s Browser`} className="h-full min-h-0" data-slot="bot-screen">
      {screen && <ComputerView contact={contact} screen={screen} thread={thread} isOnline={isOnline} onClose={onClose} />}
      {browser && <BrowserView contact={contact} browser={browser} thread={thread} isOnline={isOnline} onClose={onClose} />}
    </section>
  )
}
