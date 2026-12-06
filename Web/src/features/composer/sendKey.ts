/**
 * How UsualUI/Thread/MessageBox.swift and KeyboardShortcutsSheet.swift follow Settings › General's
 * "Send messages with" (`AppPreferences.commandReturnKey`): the setting is the settings page's
 * (`chatPreferences`); the box and the shortcut sheet read it here.
 */
import { isAppleKeyboard } from '@/features/shell/keyboard'
import { useChatPreferences } from '@/features/settings/chatPreferences'

/** Whether ⌘Return (Ctrl+Enter elsewhere) sends, with Return starting a line. */
export function useCommandReturn(): boolean {
  return useChatPreferences().commandReturnToSend
}

/** The shortcut sheet's Send row, as the setting has it. */
export function sendShortcut(commandReturn: boolean, apple = isAppleKeyboard()): { keys: string[]; hint: string } {
  if (apple) return commandReturn ? { keys: ['⌘↵'], hint: '↵ for a new line' } : { keys: ['↵'], hint: '⇧↵ for a new line' }
  return commandReturn ? { keys: ['Ctrl+Enter'], hint: 'Enter for a new line' } : { keys: ['Enter'], hint: 'Shift+Enter for a new line' }
}
