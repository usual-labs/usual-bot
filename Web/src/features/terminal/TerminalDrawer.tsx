/**
 * Placeholder for the port of UsualUI/Terminal/TerminalDrawer.swift: a Bot's shell and the
 * commands it ran, in a drawer under its chat. The shell shows it while `useShell().terminalShown`
 * and the Bot has a terminal (`useTerminalButton`), and toggles it with the header's button and ⌃`.
 * Its height (`terminalHeight`) and tab are this browser's own.
 */
import { ComingSoon } from '@/components/ComingSoon'
import { IconButton } from '@/components/IconButton'
import { X } from 'lucide-react'

/** Whether the header shows the Terminal button for a Bot, and its dot while a command runs. `null` hides it. */
export function useTerminalButton(gatewayId: string, contactId: string): { working: boolean } | null {
  void gatewayId
  return contactId.startsWith('room:') ? null : { working: false }
}

export function TerminalDrawer(props: { gatewayId: string; contactId: string; onClose: () => void }) {
  return (
    <div className="relative h-[260px] shrink-0 border-t border-border bg-pane" data-gateway={props.gatewayId} data-contact={props.contactId}>
      <div className="absolute top-2 right-2">
        <IconButton label="Hide Terminal" icon={X} look="plain" size={28} onClick={props.onClose} />
      </div>
      <ComingSoon title="The Bot’s terminal shows here." />
    </div>
  )
}
