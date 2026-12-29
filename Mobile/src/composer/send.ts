import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { staying } from '../watch/recorder'
import type { PhoneAttachment } from './attached'

/** Sends words with files. Leaving the app midway gets it iOS's extra time. `false` when they stay in the box. */
export async function sendFiles(words: string, files: readonly PhoneAttachment[], send: (words: string, files: PhoneAttachment[]) => Promise<boolean>): Promise<boolean> {
  const ms = stopwatch()
  const isSent = await staying('upload', () => send(words, [...files])).catch((error: unknown) => {
    watch('problem.upload', { words: safeWords(error) })
    return false
  })
  watch('upload.done', { files: files.length, kb: Math.round(files.reduce((sum, file) => sum + file.data.size, 0) / 1024), ms: ms(), sent: isSent })
  return isSent
}
