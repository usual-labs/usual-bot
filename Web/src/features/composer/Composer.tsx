/**
 * Placeholder for the port of UsualUI/Thread/Composer.swift and MessageBox.swift. `ThreadPane`
 * (and `RoomPane`) render it under the conversation. Mark the text box `data-typing-target`, so
 * typing anywhere in the chat lands in it, and start a call with `useShell().startCall(contactId)`.
 */
import { ComingSoon } from '@/components/ComingSoon'

export function Composer(props: { gatewayId: string; contactId: string }) {
  return (
    <div data-gateway={props.gatewayId} data-contact={props.contactId}>
      <ComingSoon title="The message box shows here." className="min-h-0" />
    </div>
  )
}
