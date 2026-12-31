/**
 * The values the chat keeps beside its transcript. Plain data, so the offline copy keeps them as they are
 * (but `originals`).
 */
import { pageAuthor } from '@/model/artifacts/pagePrompt'
import { type Attachment, type AttachmentRef, refLine, submittedImage } from '@/model/chat/attachment'
import { hiddenKind } from '@/model/chat/gatewayTurn'

/** Where a message written while the chat couldn't reach the gateway stands (`threadOutbox.ts`). */
export type OutboxState =
  /** Waits for the chat to be back, behind any written before it. */
  | 'waiting'
  /** On its way to the gateway. */
  | 'sending'
  /** The gateway didn't take it: "Not sent", with Retry, Edit and Delete. */
  | 'failed'

/** A message waiting for the running reply to end, when it goes to the Bot as a turn of its own. */
export interface QueuedMessage {
  /** The ID it was submitted under, which the gateway lists it by (`input_id`). */
  id: string
  /** What you typed, without its files. */
  text: string
  /** On this app only, and not sent until you say so: Stop took it back from the gateway, or the gateway couldn't be given it. */
  isHeld: boolean
  /** The gateway's own name for it, once the gateway has it. */
  admissionId?: string
  /** A widget's prompt, or what an artifact's page sent: shown as whose it is (`queuedFrom`), and only removable. Never held: it's dropped instead. */
  isFromWidget?: boolean
  /** Files already on the gateway that go with it. */
  files?: AttachmentRef[]
  /** The files as you picked them, so Edit can put them back in the box. In memory only: they can be large, and the gateway already has them. */
  originals?: Attachment[]
  /** Written while the chat couldn't reach the gateway: it shows at the end of the chat, not in the queue, until the gateway has it. */
  outbox?: OutboxState
  /** Why the gateway didn't take it, when `outbox` is `failed`. */
  failure?: string
}

/**
 * Starts the submission ID of a widget's prompt, and of what an artifact's page sent, so another device
 * running Usual Bot can tell it from a typed message while the turn runs: the gateway's queue doesn't carry
 * its kind.
 */
export const widgetPrefix = 'widget-'

export function queuedMessage(id: string, text: string, fields: Partial<QueuedMessage> = {}): QueuedMessage {
  return { id, text, isHeld: false, ...fields }
}

export const queuedFiles = (item: QueuedMessage): AttachmentRef[] => item.files ?? []

/** Edit puts the files back in the box, so it needs them; after a reload only Remove and Send Now are left for a message with files. */
export function canEditQueued(item: QueuedMessage): boolean {
  return !item.isFromWidget && (queuedFiles(item).length === 0 || (item.originals?.length ?? 0) > 0)
}

/** Written offline and not on the gateway yet (`threadOutbox.ts`). */
export const isOutbox = (item: QueuedMessage): boolean => item.outbox !== undefined

/** On its way to the gateway: there's nothing to take back yet. A message in the outbox counts, so the gateway's lists don't drop it. */
export function isSendingQueued(item: QueuedMessage): boolean {
  return !item.isHeld && item.admissionId === undefined
}

/** What goes to the Bot: queued images reach it with the turn, files only through their references. */
export function messageWithFiles(text: string, sent: AttachmentRef[]): string {
  return [text, ...sent.filter((ref) => ref.kind === 'file').map(refLine)].filter((part) => part !== '').join('\n\n')
}

/** How a message with files shows once sent: the text, then a line for each file. */
export function shownWithFiles(text: string, files: AttachmentRef[]): string {
  return [text, files.map(refLine).join('\n')].filter((part) => part !== '').join('\n\n')
}

export function queuedShown(item: QueuedMessage): string {
  return shownWithFiles(item.text, queuedFiles(item))
}

/**
 * What `prompt.submit` takes: images by path in `attachments`, always given so the message doesn't take images staged
 * for another, and files named in the text. A widget's prompt is hidden, and an artifact's says which page wrote it.
 */
export function queuedSubmitParams(item: QueuedMessage): Record<string, unknown> {
  const files = queuedFiles(item)
  const params = { text: messageWithFiles(item.text, files), attachments: files.filter((ref) => ref.kind === 'image').map(submittedImage) }
  if (!item.isFromWidget) return params
  const author = pageAuthor(item.text)
  return { ...params, ...(author ? { turn_author: author } : { display_kind: hiddenKind }) }
}

/** What the offline copy keeps: never the original files. */
export function cachedQueued(item: QueuedMessage): QueuedMessage {
  const { originals: _originals, ...kept } = item
  return kept
}

// MARK: - Side questions and background tasks

export type SideAnswer = { kind: 'waiting' } | { kind: 'answered'; text: string } | { kind: 'failed'; reason: string }

/** A quick question about the chat, answered on the side: the Bot keeps working and the question never enters its history (Hermes's `/btw`). Shown until you dismiss it. */
export interface SideQuestion {
  /** The gateway's task ID once it took the question; a local one before. */
  id: string
  question: string
  answer: SideAnswer
}

/** A task handed to a fresh Bot that works in the background (Hermes's `/bg`) while the chat goes on. Its answer joins the chat when it's done. */
export interface BackgroundTask {
  /** The gateway's task ID once it took the task; a local one before. */
  id: string
  task: string
}

/** The words after one of `commands` that starts `text`, if there are any. */
export function wordsAfter(commands: string[], text: string): string | null {
  const trimmedText = text.replace(/^ +/, '')
  const space = trimmedText.indexOf(' ')
  const first = space < 0 ? trimmedText : trimmedText.slice(0, space)
  if (first === '' || !commands.includes(first.toLowerCase())) return null
  const rest = space < 0 ? '' : trimmedText.slice(space + 1).trim()
  return rest === '' ? null : rest
}

/** `/btw` and its words: the side question in a message, if it is one. */
export const sideQuestionIn = (text: string) => wordsAfter(['/btw'], text)
/** `/bg` (or `/background`) and its words: the background task in a message, if it is one. */
export const backgroundTaskIn = (text: string) => wordsAfter(['/bg', '/background'], text)
