/**
 * Placeholder for the port of UsualUI/Screen/ScreenView.swift and BrowserView.swift: a Bot's
 * computer or its browser. The Mac opens a window and iPhone a full-screen cover; the web shows it
 * over the whole page at `/c/:contactId/computer` (or `/browser`), so Back closes it. The shell
 * draws the frame's close button; `onClose` goes back to the chat.
 */
import { ComingSoon } from '@/components/ComingSoon'

export type ScreenKind = 'computer' | 'browser'

/** Which of the header's Computer and Browser buttons show for a Bot, and their dot while it uses one. `null` hides a button. */
export function useScreenButtons(gatewayId: string, contactId: string): { computer: { working: boolean } | null; browser: { working: boolean } | null } {
  void gatewayId
  const isBot = !contactId.startsWith('room:')
  return { computer: isBot ? { working: false } : null, browser: isBot ? { working: false } : null }
}

export function ScreenView(props: { gatewayId: string; contactId: string; kind: ScreenKind; onClose: () => void }) {
  return (
    <div className="h-full" data-gateway={props.gatewayId} data-contact={props.contactId}>
      <ComingSoon title={props.kind === 'computer' ? 'The Bot’s computer shows here.' : 'The Bot’s browser shows here.'} />
    </div>
  )
}
