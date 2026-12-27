import { quotedMessage } from '@/features/composer/quotes'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { DraftEntry } from '@/model/drafts'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { staying } from '../watch/recorder'
import { attached } from './attached'

/** Sends what's in a chat's message box: its words, quotes and files. `false` when it stays there. */
export async function sendDraft(thread: ChatThread, draft: DraftEntry): Promise<boolean> {
  const words = quotedMessage(draft.quotes, draft.text)
  const files = attached.of(thread.contactId)
  watch('send.tap', { characters: words.length, files: files.length, quotes: draft.quotes.length, running: thread.state.isRunning, holds: !thread.canSend })
  if (files.length === 0) thread.send(words)
  else {
    const ms = stopwatch()
    // Leaving the app mid-upload gets it iOS's extra time.
    const isSent = await staying('upload', () => thread.sendWithAttachments(words, [...files])).catch((error: unknown) => {
      watch('problem.upload', { words: safeWords(error) })
      return false
    })
    watch('upload.done', { files: files.length, kb: Math.round(files.reduce((sum, file) => sum + file.data.size, 0) / 1024), ms: ms(), sent: isSent })
    if (!isSent) return false
    attached.remove(thread.contactId, new Set(files.map((file) => file.id)))
  }
  draft.setText('')
  draft.setQuotes([])
  return true
}
