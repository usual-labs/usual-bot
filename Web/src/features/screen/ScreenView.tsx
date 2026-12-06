/**
 * A Bot's computer or its browser (BotScreen.tsx, the port of UsualUI/Screen/ScreenView.swift and
 * BrowserView.swift). The Mac opens a window and iPhone a full-screen cover; the web shows it
 * over the whole page at `/c/:contactId/computer` (or `/browser`), so Back closes it. The shell
 * draws the frame's close button; `onClose` goes back to the chat.
 */
import { useEffect, useMemo } from 'react'
import { BotScreen } from '@/features/screen/BotScreen'
import type { ChatThread } from '@/model/chat/ChatThread'
import { useModel } from '@/model/observable'
import { useApp, useGateway, useThread } from '@/model/react'
import { mediaHub } from '@/model/screen/mediaHub'

export type ScreenKind = 'computer' | 'browser'

/** The running turn is using a tool whose name passes `test` right now. */
function isUsing(thread: ChatThread | null, test: (name: string) => boolean): boolean {
  if (!thread?.state.isRunning) return false
  const last = thread.state.items[thread.state.items.length - 1]?.content
  return last?.kind === 'activity' && last.steps.some((step) => step.state === 'running' && test(step.name))
}

/**
 * Which of the header's Computer and Browser buttons show for a Bot, and their dot while it uses
 * one. `null` hides a button: the computer shows once the gateway says the Bot has a screen, the
 * browser once the plugin says it browses with your real profile. Both are asked again as the chat
 * opens and as the gateway comes back.
 */
export function useScreenButtons(gatewayId: string, contactId: string): { computer: { working: boolean } | null; browser: { working: boolean } | null } {
  const app = useApp()
  const gateway = useGateway(gatewayId)
  const contact = gateway?.contact(contactId) ?? null
  const isBot = contact?.kind === 'agent'
  const hub = mediaHub(app)
  const screen = useModel(useMemo(() => (gateway && contact && isBot ? hub.screen(gateway, contact) : null), [hub, gateway, contact, isBot]))
  const browser = useModel(useMemo(() => (gateway && contact && isBot ? hub.browser(gateway, contact) : null), [hub, gateway, contact, isBot]))
  const thread = useThread(isBot ? contactId : null)
  const isOnline = gateway?.linkState.isOnline ?? false
  useEffect(() => {
    if (!isOnline) return
    void screen?.refresh()
    void browser?.refresh()
  }, [screen, browser, isOnline])
  return {
    computer: screen?.hasScreen ? { working: isUsing(thread, (name) => name === 'computer_use') } : null,
    browser: browser?.isAvailable ? { working: isUsing(thread, (name) => name.startsWith('browser')) } : null
  }
}

export function ScreenView(props: { gatewayId: string; contactId: string; kind: ScreenKind; onClose: () => void }) {
  return <BotScreen gatewayId={props.gatewayId} contactId={props.contactId} kind={props.kind} onClose={props.onClose} />
}
