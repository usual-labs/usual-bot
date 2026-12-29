/**
 * An approval you answered, as the transcript keeps it. Each turn's answers are one item (`Content`
 * `approvals`), which the chat doesn't draw. The cards themselves go once answered.
 */
import { startsTurn } from '@/model/chat/botTalk'
import type { ApprovalKind } from '@/model/chat/approvalWords'
import type { ApprovalChoice } from '@/model/chat/prompts'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

export interface AnsweredApproval {
  /** Shortened as the card showed it: a command, or a folder's path or a site's host. */
  command: string
  choice: ApprovalChoice
  /** Rooms only: the member that asked, by name as the room showed it then. */
  asker?: string
  /** Absent in copies kept before it was: a command, as every card was then. */
  subject?: ApprovalKind
}

/**
 * The approvals line of the turn under way: answers are kept together until a new turn starts.
 * `from`: where the running turn began. A turn started on another device may have no item that
 * starts it yet, so a line above that belongs to the turn before.
 */
export function approvalsLineInTurn(items: readonly TranscriptItem[], from = 0): number | null {
  for (let index = items.length - 1; index >= Math.max(from, 0); index--) {
    if (items[index].content.kind === 'approvals') return index
    if (startsTurn(items[index])) return null
  }
  return null
}

/** `items` with `answer` added to the turn's approvals line, or `null` when a new line should start. */
export function withAnswered(items: readonly TranscriptItem[], answer: AnsweredApproval, from = 0): TranscriptItem[] | null {
  const index = approvalsLineInTurn(items, from)
  if (index === null) return null
  const line = items[index]
  if (line.content.kind !== 'approvals') return null
  const changed: TranscriptItem = { ...line, content: { kind: 'approvals', answers: [...line.content.answers, answer] } }
  return items.map((item, at) => (at === index ? changed : item))
}
