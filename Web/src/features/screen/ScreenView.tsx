/**
 * A Bot's computer or its browser, over the whole page at `/c/:contactId/computer` (or `/browser`), so Back
 * closes it. The Mac app opens that address in a window of its own (`ChatWindow.tsx`). The shell draws the
 * frame's close button; `onClose` goes back to the chat.
 */
import { useEffect, useMemo } from 'react'
import { composerState } from '@/features/composer/composerState'
import { BotScreen } from '@/features/screen/BotScreen'
import { useShellNavigation } from '@/features/shell/navigation'
import type { ChatThread } from '@/model/chat/ChatThread'
import { useModel } from '@/model/observable'
import { useApp, useGateway, useThread } from '@/model/react'
import { mediaHub } from '@/model/screen/mediaHub'
import { type BotMachine, draftSetUp, pressed } from '@/model/screen/setUpAsk'

export type ScreenKind = BotMachine

/** The running turn is using a tool whose name passes `test` right now. */
function isUsing(thread: ChatThread | null, test: (name: string) => boolean): boolean {
  if (!thread?.state.isRunning) return false
  const last = thread.state.items[thread.state.items.length - 1]?.content
  return last?.kind === 'activity' && last.steps.some((step) => step.state === 'running' && test(step.name))
}

export interface ScreenButton {
  /** The Bot is using it now. */
  working: boolean
  /** Opens it, or puts a message about setting it up in the Bot's box. */
  press: () => void
}

/**
 * A Bot's Computer and Browser buttons. Both always show and look the same, set up or not: a press on one that
 * isn't asks the Bot about it (`setUpAsk.ts`). What's there is asked again as the chat opens and as the gateway
 * comes back.
 */
export function useScreenButtons(gatewayId: string, contactId: string): Record<BotMachine, ScreenButton> {
  const app = useApp()
  const navigation = useShellNavigation()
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
  const press = (machine: BotMachine) => {
    if (!gateway || !contact) return
    // At once when it's there: a window opened after a wait isn't always allowed.
    if ((machine === 'computer' ? screen : browser)?.isSetUp) return navigation.openScreen(machine)
    void pressed(hub, gateway, contact, machine).then((does) => {
      if (does === 'open') return navigation.openScreen(machine)
      const box = composerState(gateway.id, contact.id)
      box.stopEditing()
      draftSetUp(gateway, contact, machine)
      box.requestFocus()
    })
  }
  return {
    computer: { working: isUsing(thread, (name) => name === 'computer_use'), press: () => press('computer') },
    browser: { working: isUsing(thread, (name) => name.startsWith('browser')), press: () => press('browser') }
  }
}

export function ScreenView(props: { gatewayId: string; contactId: string; kind: ScreenKind; onClose: () => void }) {
  return <BotScreen gatewayId={props.gatewayId} contactId={props.contactId} kind={props.kind} onClose={props.onClose} />
}
