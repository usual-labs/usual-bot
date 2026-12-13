/**
 * A voice call with a Bot (CallPanel.tsx, the port of UsualUI/Call/CallView.swift, the Mac's
 * `CallBar`). The shell shows it under the chat's header while `useShell().calling` is that Bot; `onEnd`
 * ends it. Start one with `useShell().startCall(contactId)` (the message box's call button, the
 * phone header's ⋯ › Voice Call, ⌘K).
 */
import { CallPanel } from '@/features/voice/CallPanel'

export function CallView(props: { gatewayId: string; contactId: string; onEnd: () => void }) {
  return <CallPanel gatewayId={props.gatewayId} contactId={props.contactId} onEnd={props.onEnd} />
}
