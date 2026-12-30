/** The tabs whose Bot is using what they show now: a green dot. */
import { isRunningCommand } from '@/model/chat/botCommand'
import type { Contact } from '@/model/contact'
import type { PaneTabKind } from '@/model/pane/tabs'
import { useThread } from '@/model/react'
import { isUsingTool } from '@/model/terminal/botCommands'

export function useWorkingTabs(contact: Contact): Partial<Record<PaneTabKind, boolean>> {
  const thread = useThread(contact.kind === 'agent' ? contact.id : null)
  if (!thread?.state.isRunning) return {}
  const { items, isRunning } = thread.state
  return {
    browser: isUsingTool(items, isRunning, (tool) => tool.startsWith('browser')),
    computer: isUsingTool(items, isRunning, (tool) => tool === 'computer_use'),
    commands: isRunningCommand(items, isRunning)
  }
}
