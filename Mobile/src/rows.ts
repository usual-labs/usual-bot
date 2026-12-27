import type { ChatThread } from '@/model/chat/ChatThread'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import type { TurnFailure } from '@/model/chat/turnFailure'
import { dateLabels } from '@/features/thread/dateLabels'
import { outboxWords } from '@/features/thread/outboxWords'
import { joins, shownItem, transcriptRows, type WorkingWords, workingWords } from '@/features/thread/transcriptRows'

/** One line of the chat's list. */
export type ChatRow =
  | { kind: 'item'; key: string; item: TranscriptItem; date: string | undefined; joinsAbove: boolean; joinsBelow: boolean }
  /** What the Bot is writing or doing now. */
  | { kind: 'live'; key: 'live'; draft: string; working: WorkingWords }
  /** Yours, not with the gateway yet: what you send goes behind these, so they have to show. */
  | { kind: 'unsent'; key: string; message: QueuedMessage; failed: boolean; words: string; retry: (() => void) | null }
  /** What the Bot waits on you for (`Cards.tsx`). */
  | { kind: 'cards'; key: 'cards' }
  /** The last reply didn't finish: what happened, where its notice would be. */
  | { kind: 'failure'; key: string; failure: TurnFailure }

/** What the chat shows, worked out by the web's own rules (`transcriptRows.ts`), as its Simple view. */
export function chatRows(thread: ChatThread): ChatRow[] {
  const { state } = thread
  const { items } = state
  const dates = dateLabels(items)
  const rows: ChatRow[] = []
  for (const row of transcriptRows(items, items.length, 0, [], false)) {
    if (row.kind === 'item' && state.failure?.noticeId === row.id) {
      rows.push({ kind: 'failure', key: `failure:${row.id}`, failure: state.failure })
    } else if (row.kind === 'item') {
      const { above, below } = joins(items, row.index, dates, false)
      rows.push({ kind: 'item', key: `${thread.transcriptLoad}:${row.id}`, item: shownItem(items, row.index), date: dates.get(row.id), joinsAbove: above, joinsBelow: below })
    } else if (row.kind === 'live' && state.isRunning) {
      // Waiting on you, it isn't thinking.
      if (state.draft !== '' || !thread.needsYou) rows.push({ kind: 'live', key: 'live', draft: state.draft, working: workingWords(state) })
    } else if (row.kind === 'cards' && thread.needsYou) {
      rows.push({ kind: 'cards', key: 'cards' })
    }
  }
  for (const message of thread.queuedOnGateway.filter((item) => !item.isFromWidget)) {
    rows.push({ kind: 'unsent', key: message.id, message, failed: false, words: message.isHeld ? 'Held because you stopped the reply. It goes with your next message.' : 'Goes when this reply ends', retry: null })
  }
  for (const message of thread.outbox) {
    const status = thread.outboxStatus(message)
    const retry = thread.canRetryUnsent(message) ? () => thread.retryUnsent(message) : null
    rows.push({ kind: 'unsent', key: message.id, message, failed: status?.kind === 'notSent', words: outboxWords(status), retry })
  }
  return rows
}
