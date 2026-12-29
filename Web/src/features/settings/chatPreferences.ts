/**
 * How chats show and send, kept per device. Views read them with `useChatPreferences()` and follow a
 * change at once.
 */
import { local } from '@/lib/storage'
import { Observable, useModel } from '@/model/observable'

export const chatPreferenceKeys = {
  /** Off: a routine's result folds into one line you click to read (`RoutineLine`). */
  showsRoutineResults: 'showRoutineResults',
  /** Off: a post on X a reply links to shows only as a link (`XPostCard`). */
  showsXPosts: 'showXPosts',
  /** On: ⌘Return (Ctrl+Return off a Mac) sends and Return adds a line. Not on the iPhone. */
  commandReturnToSend: 'commandReturnToSend',
  /** The Mac only: each Bot has a terminal under its chat (`TerminalDrawer`). */
  offersTerminal: 'offersTerminal',
  /** Labs, off: the rail of days and your messages beside a conversation (`ChatRail`). */
  showsOutline: 'labs.chatOutline'
} as const

export type ChatPreference = keyof typeof chatPreferenceKeys

export class ChatPreferences extends Observable {
  /** Off until you turn it on. It was part of the Advanced view, so it stays for those who had picked that. */
  get offersTerminal(): boolean {
    return (local.get(chatPreferenceKeys.offersTerminal) ?? local.get('advancedView')) === '1'
  }

  get showsRoutineResults(): boolean {
    return local.get(chatPreferenceKeys.showsRoutineResults) !== '0'
  }

  get showsXPosts(): boolean {
    return local.get(chatPreferenceKeys.showsXPosts) !== '0'
  }

  get commandReturnToSend(): boolean {
    return local.get(chatPreferenceKeys.commandReturnToSend) === '1'
  }

  get showsOutline(): boolean {
    return local.get(chatPreferenceKeys.showsOutline) === '1'
  }

  set(preference: ChatPreference, on: boolean) {
    if (this[preference] === on) return
    local.set(chatPreferenceKeys[preference], on ? '1' : '0')
    this.changed()
  }
}

export const chatPreferences = new ChatPreferences()

export function useChatPreferences(): ChatPreferences {
  return useModel(chatPreferences)
}
