/**
 * Port of HermesKit/Chat/AnsweredApproval.swift: an approval you answered, as the transcript keeps
 * it. Each turn's answers fold into one quiet line that opens to show each command, folder or site
 * with its answer (`Content` `approvals`). The cards themselves go once answered.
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

const subjectOf = (answer: AnsweredApproval): ApprovalKind => answer.subject ?? 'command'

/** The folded line: "Allowed 3 commands · Denied 1", or bare counts ("Allowed 3 · Denied 1") once a folder or site is among them. */
export function answeredSummary(answers: readonly AnsweredApproval[]): string {
  const allowed = answers.filter((answer) => answer.choice !== 'deny').length
  const denied = answers.length - allowed
  const parts: string[] = []
  if (!answers.every((answer) => subjectOf(answer) === 'command')) {
    if (allowed > 0) parts.push(`Allowed ${allowed}`)
    if (denied > 0) parts.push(`Denied ${denied}`)
    return parts.join(' · ')
  }
  if (allowed > 0) parts.push(allowed === 1 ? 'Allowed 1 command' : `Allowed ${allowed} commands`)
  if (denied > 0) parts.push(parts.length > 0 ? `Denied ${denied}` : denied === 1 ? 'Denied 1 command' : `Denied ${denied} commands`)
  return parts.join(' · ')
}

/** A folder or site says which it is above its path or host; a command needs no label. */
export function subjectLabel(answer: AnsweredApproval): string | null {
  switch (subjectOf(answer)) {
    case 'folder':
      return 'Folder'
    case 'site':
      return 'Site'
    default:
      return null
  }
}

/** What the answer was, in a few words, beside the command when the line opens. */
export function answerWords(answer: AnsweredApproval): string {
  switch (answer.choice) {
    case 'once':
      return 'Allowed once'
    case 'session':
      return 'Allowed in this chat'
    case 'always':
      return 'Always allowed'
    case 'deny':
      return 'Denied'
  }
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
