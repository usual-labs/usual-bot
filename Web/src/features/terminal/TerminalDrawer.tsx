/**
 * A Bot's shell and the commands it ran, in a drawer under its chat (BotTerminal.tsx, the port of
 * UsualUI/Terminal/TerminalDrawer.swift). The shell shows it while `useShell().terminalShown`
 * and the Bot has a terminal (`useTerminalButton`), and toggles it with the header's button and ⌃`.
 * Its height (`terminalHeight`) and tab are this browser's own.
 */
import { BotTerminal } from '@/features/terminal/BotTerminal'

/** Whether the header shows the Terminal button for a Bot, and its dot while a command runs. `null` hides it. */
export function useTerminalButton(gatewayId: string, contactId: string): { working: boolean } | null {
  void gatewayId
  return contactId.startsWith('room:') ? null : { working: false }
}

export function TerminalDrawer(props: { gatewayId: string; contactId: string; onClose: () => void }) {
  return <BotTerminal gatewayId={props.gatewayId} contactId={props.contactId} onClose={props.onClose} />
}
