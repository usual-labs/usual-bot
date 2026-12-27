/**
 * Port of UsualUI/Thread/DroppedItems+Notice.swift: under the message box, what was dropped or
 * pasted that isn't attached, and why.
 */

export type AttachmentReason =
  | { kind: 'unreadable' }
  | { kind: 'folder' }
  | { kind: 'tooLarge'; limit: number }
  /** Read after you'd left the chat it was dropped on. */
  | { kind: 'chatLeft' }

export interface AttachmentProblem {
  name: string | null
  reason: AttachmentReason
}

/** `null` when everything was attached. */
export function attachmentNotice(problems: readonly AttachmentProblem[]): string | null {
  const first = problems[0]
  if (!first) return null
  if (problems.length === 1) return sentence(first)
  return problems.every((problem) => problem.reason.kind === 'chatLeft')
    ? `${problems.length} files aren’t attached: you left the chat they were dropped on.`
    : `${problems.length} files aren’t attached: they couldn’t be read or are too big.`
}

function sentence({ name, reason }: AttachmentProblem): string {
  const named = name === null || name === '' ? null : `“${cutMiddle(name, 40)}”`
  switch (reason.kind) {
    case 'unreadable':
      return `${named ?? 'That item'} couldn’t be read, so it isn’t attached.`
    case 'folder':
      return `${named ?? 'That'} is a folder, so it isn’t attached. Drop the files in it.`
    case 'tooLarge':
      return `${named ?? 'That file'} is over the ${limitMegabytes(reason.limit)} MB limit, so it isn’t attached.`
    case 'chatLeft':
      return `${named ?? 'That file'} isn’t attached: you left the chat it was dropped on.`
  }
}

/**
 * As the app says limits elsewhere: a chat's are binary megabytes (50 MB is 52,428,800 bytes), a
 * room's decimal ones (`maxRoomFileBytes`, 15,000,000 bytes, "15 MB").
 */
export function limitMegabytes(bytes: number): number {
  return bytes % 1_000_000 === 0 ? bytes / 1_000_000 : Math.floor(bytes / 1024 / 1024)
}

/** A long name cut in its middle, its start and end (the extension) left: "Screen Recording 2026-…14.02.11.mov". */
export function cutMiddle(name: string, length: number): string {
  const characters = Array.from(name)
  if (characters.length <= length) return name
  const tail = Math.floor((length - 1) / 2)
  return characters.slice(0, length - 1 - tail).join('') + '…' + characters.slice(characters.length - tail).join('')
}
