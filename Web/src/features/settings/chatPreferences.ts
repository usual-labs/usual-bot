/**
 * Which view the app shows and how chats show and send, kept per browser. Views read them with
 * `useChatPreferences()` and follow a change at once; words written where nothing watches, such as a
 * notification's, read `chatPreferences.advancedView` directly.
 *
 * The two views: Simple, the default, shows what Bots say and what they need from you; Advanced also shows
 * how they work: commands, tool steps, branches, models and tokens. Simple hides the lines for tools a Bot
 * used (`TranscriptItem.isToolActivity`), which the old "Show what Bots do with tools" switch did.
 */
import { local } from '@/lib/storage'
import { Observable, useModel } from '@/model/observable'

export const chatPreferenceKeys = {
  /** On: the Advanced view. Unset until you pick one, which "You're in" asks (`viewChosen`). */
  advancedView: 'advancedView',
  /** Off: a routine's result folds into one line you click to read (`RoutineLine`). */
  showsRoutineResults: 'showRoutineResults',
  /** Off: a post on X a reply links to shows only as a link (`XPostCard`). */
  showsXPosts: 'showXPosts',
  /** On: ⌘Return (Ctrl+Return off a Mac) sends and Return adds a line. Not on the iPhone. */
  commandReturnToSend: 'commandReturnToSend',
  /** Labs, off: the rail of days and your messages beside a conversation (`ChatRail`). */
  showsOutline: 'labs.chatOutline',
  /** TRYING OUT, one of the two goes before this merges. On: the chat's header is separate pills (`ChatHeader`). */
  splitHeader: 'labs.splitHeader'
} as const

export type ChatPreference = keyof typeof chatPreferenceKeys

export class ChatPreferences extends Observable {
  get advancedView(): boolean {
    return local.get(chatPreferenceKeys.advancedView) === '1'
  }

  /** Whether a view was picked in this app, so "You're in" doesn't ask again. */
  get viewChosen(): boolean {
    return local.get(chatPreferenceKeys.advancedView) !== null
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

  get splitHeader(): boolean {
    return local.get(chatPreferenceKeys.splitHeader) === '1'
  }

  set(preference: ChatPreference, on: boolean) {
    // Picking the view it's already in still counts as picking it (`viewChosen`).
    if (this[preference] === on && (preference !== 'advancedView' || this.viewChosen)) return
    local.set(chatPreferenceKeys[preference], on ? '1' : '0')
    this.changed()
  }
}

export const chatPreferences = new ChatPreferences()

export function useChatPreferences(): ChatPreferences {
  return useModel(chatPreferences)
}
