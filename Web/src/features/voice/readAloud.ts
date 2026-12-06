/**
 * Port of UsualUI/Thread/ReadAloud.swift's entry points for the views: a message's Read Aloud
 * reads it in the browser's voice (Settings › Voice), one at a time, and not during a call. `id`
 * says which message, so its button can show Stop while it's the one being read.
 */
import { useModel } from '@/model/observable'
import { readAloudModel } from '@/model/voice/readAloud'

/** Reads `text` (Markdown: code and file lines are left out) in place of whatever was read before. */
export function readAloud(text: string, id: string): void {
  readAloudModel.read(text, id)
}

export function stopReadAloud(): void {
  readAloudModel.stop()
}

/** The message being read, as the `id` given to `readAloud`; re-renders as it changes. */
export function useReadAloud(): { readingId: string | null } {
  return { readingId: useModel(readAloudModel).key }
}
