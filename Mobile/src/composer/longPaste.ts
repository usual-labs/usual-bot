import { isLongPaste, pasteLineLimit } from '@/model/chat/pastedText'

/** What was put in the box in one go, when it's long enough to be a file of its own: iOS says only what the text is now. */
export function longPasteIn(before: string, after: string): string | null {
  if (after.length - before.length < pasteLineLimit) return null
  let start = 0
  while (start < before.length && before[start] === after[start]) start++
  let end = 0
  while (end < before.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  const pasted = after.slice(start, after.length - end)
  return isLongPaste(pasted) ? pasted : null
}
