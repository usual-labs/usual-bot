/**
 * Port of UsualUI/Settings/AppPreferences.swift's chat keys (`showToolActivity`,
 * `showRoutineResults`, `commandReturnToSend`): how chats show and send, kept per browser. The
 * transcript and the message box read them with `useChatPreferences()` and follow a change at once.
 */
import { local } from '@/lib/storage'
import { Observable, useModel } from '@/model/observable'

export const chatPreferenceKeys = {
  /** Off: chats leave out the lines for tools a Bot used (`TranscriptItem.isToolActivity`). */
  showsToolActivity: 'showToolActivity',
  /** Off: a routine's result folds into one line you click to read (`RoutineLine`). */
  showsRoutineResults: 'showRoutineResults',
  /** On: ⌘Return (Ctrl+Return off a Mac) sends and Return adds a line. The Mac's only. */
  commandReturnToSend: 'commandReturnToSend'
} as const

export type ChatPreference = keyof typeof chatPreferenceKeys

export class ChatPreferences extends Observable {
  get showsToolActivity(): boolean {
    return local.get(chatPreferenceKeys.showsToolActivity) !== '0'
  }

  get showsRoutineResults(): boolean {
    return local.get(chatPreferenceKeys.showsRoutineResults) !== '0'
  }

  get commandReturnToSend(): boolean {
    return local.get(chatPreferenceKeys.commandReturnToSend) === '1'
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
