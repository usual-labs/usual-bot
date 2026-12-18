/** Port of UsualUI/Thread/TranscriptAnnouncements.swift: what screen readers hear about changes in the open conversation that don't move their focus. */
import { splitQuotes } from '@/features/composer/quotes'
import { splitAttachments } from '@/model/chat/attachment'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { messageBlocks } from '@/features/thread/markdownBlocks'

/** Search showed this message. */
export function foundAnnouncement(item: TranscriptItem): string {
  const content = item.content
  if (content.kind !== 'user' && content.kind !== 'assistant' && content.kind !== 'member') return 'Found the message'
  // Plain words: no quote, attachments, files, headings' or lists' marks.
  const body = splitQuotes(splitAttachments(content.text).text).text
  const words = messageBlocks(body)
    .flatMap((block) => (block.kind === 'markdown' ? [block.text] : []))
    .join(' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`|~-]+/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  if (words === '') return 'Found the message'
  return `Found: ${[...words].length > 120 ? [...words].slice(0, 120).join('') + '…' : words}`
}

/** How many cards of each kind wait for you in a conversation. */
export interface WaitingCards {
  approvals: number
  questions: number
  secrets: number
  vault: number
  connections: number
}

/** A card asking you for something came into the open conversation. Answering one says nothing. */
export function appearedAnnouncement(old: WaitingCards, next: WaitingCards, agent: string): string | null {
  if (next.approvals > old.approvals) return `${agent} wants your OK to run a command`
  if (next.questions > old.questions) return `${agent} has a question for you`
  if (next.secrets > old.secrets) return `${agent} needs a secret`
  if (next.vault > old.vault) return `${agent} needs a password, login or code`
  if (next.connections > old.connections) return `${agent} wants you to connect apps`
  return null
}
