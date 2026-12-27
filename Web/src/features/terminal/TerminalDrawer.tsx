/**
 * A Bot's shell and the commands it ran, in a drawer under its chat (BotTerminal.tsx, the port of
 * UsualUI/Terminal/TerminalDrawer.swift). The shell shows it while `useShell().terminalShown`
 * and the Bot has a terminal (`useTerminalButton`), and toggles it from the name's menu, the profile and ⌘J or ⌃`.
 * Its height (`terminalHeight`) and tab are this browser's own.
 */
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { BotTerminal } from '@/features/terminal/BotTerminal'
import { isRunningCommand } from '@/model/chat/botCommand'
import { useGateway, useThread } from '@/model/react'

/** Whether a Bot has a terminal to show, and whether a command runs in it. `null` hides it: the terminal is the Advanced view's. Every Bot has one; a sandboxed shell says so inside. */
export function useTerminalButton(gatewayId: string, contactId: string): { working: boolean } | null {
  const contact = useGateway(gatewayId)?.contact(contactId) ?? null
  const isBot = contact?.kind === 'agent'
  const thread = useThread(isBot ? contactId : null)
  const { advancedView } = useChatPreferences()
  if (!isBot || !advancedView) return null
  return { working: thread ? isRunningCommand(thread.state.items, thread.state.isRunning) : false }
}

export function TerminalDrawer(props: { gatewayId: string; contactId: string; onClose: () => void }) {
  return <BotTerminal gatewayId={props.gatewayId} contactId={props.contactId} onClose={props.onClose} />
}
