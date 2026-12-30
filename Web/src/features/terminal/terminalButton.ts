import { useChatPreferences } from '@/features/settings/chatPreferences'
import { isRunningCommand } from '@/model/chat/botCommand'
import { useGateway, useThread } from '@/model/react'

/** Whether a Bot has a terminal to open, and whether a command of its own runs now. `null` hides it: it's off in Settings › General. Every Bot has one; a sandboxed one says so inside. */
export function useTerminalButton(gatewayId: string, contactId: string): { working: boolean } | null {
  const contact = useGateway(gatewayId)?.contact(contactId) ?? null
  const isBot = contact?.kind === 'agent'
  const thread = useThread(isBot ? contactId : null)
  const { offersTerminal } = useChatPreferences()
  if (!isBot || !offersTerminal) return null
  return { working: thread ? isRunningCommand(thread.state.items, thread.state.isRunning) : false }
}
