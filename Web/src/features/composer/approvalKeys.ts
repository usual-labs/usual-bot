/**
 * Port of UsualUI/Thread/ApprovalCard.swift's `ApprovalKeys` and MessageBox.swift's
 * `keysGoToApproval`: while an approval waits above an empty message box, Return and 1 allow it
 * once and 2 doesn't allow it. The wider allows take no key, so a slip never allows more than this
 * once. Only the oldest card waiting takes them, and only by keyboard: a page used by touch has none.
 */
import type { KeyPress } from '@/features/composer/keys'
import type { ApprovalChoice } from '@/model/chat/prompts'

/** The oldest approval waiting, which the box's keys answer. */
export interface ApprovalKeys {
  choices: readonly ApprovalChoice[]
  answer: (choice: ApprovalChoice) => void
}

/** What the empty message box says while an approval waits in its chat or room. Short: Allow once's button shows that Return picks it. */
export const approvalPlaceholder = 'Answer the card above'

const picks: Record<string, ApprovalChoice> = { Enter: 'once', '1': 'once', '2': 'deny' }

/**
 * The choice a key press picks, or `null` when it's the box's. `boxEmpty`: nothing for Return or a
 * digit to send or change: no text, files, quotes, edit, menu or dictation.
 */
export function approvalKeyChoice(press: KeyPress, boxEmpty: boolean, choices: readonly ApprovalChoice[]): ApprovalChoice | null {
  // An input method's Return or digit finishes its text.
  if (!boxEmpty || press.isComposing || press.keyCode === 229) return null
  if (press.shiftKey || press.altKey || press.metaKey || press.ctrlKey) return null
  const choice = picks[press.key]
  return choice !== undefined && choices.includes(choice) ? choice : null
}
