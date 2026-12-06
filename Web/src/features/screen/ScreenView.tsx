/**
 * A Bot's computer or its browser (BotScreen.tsx, the port of UsualUI/Screen/ScreenView.swift and
 * BrowserView.swift). The Mac opens a window and iPhone a full-screen cover; the web shows it
 * over the whole page at `/c/:contactId/computer` (or `/browser`), so Back closes it. The shell
 * draws the frame's close button; `onClose` goes back to the chat.
 */
import { BotScreen } from '@/features/screen/BotScreen'

export type ScreenKind = 'computer' | 'browser'

/** Which of the header's Computer and Browser buttons show for a Bot, and their dot while it uses one. `null` hides a button. */
export function useScreenButtons(gatewayId: string, contactId: string): { computer: { working: boolean } | null; browser: { working: boolean } | null } {
  void gatewayId
  const isBot = !contactId.startsWith('room:')
  return { computer: isBot ? { working: false } : null, browser: isBot ? { working: false } : null }
}

export function ScreenView(props: { gatewayId: string; contactId: string; kind: ScreenKind; onClose: () => void }) {
  return <BotScreen gatewayId={props.gatewayId} contactId={props.contactId} kind={props.kind} onClose={props.onClose} />
}
