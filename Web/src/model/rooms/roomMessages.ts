/**
 * Port of HermesKit/Rooms/RoomMessages.swift and `RoomUpload` from RoomThread+Files.swift: the
 * files a room message carries, which message a member's reply answers, and how the gateway files
 * an upload.
 */
import { field, rows, str } from '@/gateway/json'
import { readable } from '@/model/chat/summary'

export type RoomFileKind = 'image' | 'pdf' | 'file'

/**
 * A file sent with a room message: an entry of a `message.user` or `message.member` event's
 * `attachments` (`session_rules/hosted_attachments.py`). The bytes stay on the gateway until
 * `groups.attachment.download` reads them.
 */
export interface RoomFile {
  /** `att_` and 32 hex digits. */
  attachmentId: string
  /** The message it came with, which the download names. */
  eventId: string
  kind: RoomFileKind
  name: string
  size: number
  mime: string
}

const kinds: RoomFileKind[] = ['image', 'pdf', 'file']

/** An event's `attachments`; entries it can't read are left out. */
export function roomFiles(value: unknown, eventId: string): RoomFile[] {
  return rows(value).flatMap((row) => {
    const id = str(field(row, 'attachment_id'))
    const name = str(field(row, 'name'))
    if (id === undefined || name === undefined) return []
    const kind = str(field(row, 'kind')) as RoomFileKind | undefined
    const size = field(row, 'size')
    return [
      {
        attachmentId: id,
        eventId,
        kind: kind !== undefined && kinds.includes(kind) ? kind : 'file',
        name,
        size: typeof size === 'number' && Number.isFinite(size) ? Math.trunc(size) : 0,
        mime: str(field(row, 'mime')) ?? 'application/octet-stream'
      }
    ]
  })
}

/** As `groups.send`'s `attachments` names it: exactly these five fields, or the gateway refuses it. */
export function fileManifest(file: RoomFile): Record<string, unknown> {
  return { attachment_id: file.attachmentId, kind: file.kind, name: file.name, size: file.size, mime: file.mime }
}

/** The message a member's reply answers, shown as a small quote above the reply. */
export interface RoomReplyTo {
  /** The transcript item to jump to. */
  itemId: number
  /** Who wrote it: a member ID, or `null` for you (or a routine posting as you). */
  memberId: string | null
  /** One plain line of it. */
  text: string
}

interface Message {
  itemId: number
  memberId: string | null
  /** As written, for its @mentions; the quote makes it one plain line. */
  text: string
  discussion: string | null
  round: number | null
  /** The message this one answers, by event ID. */
  answers: string | null
}

/**
 * Which message each member reply answers, worked out from the log as it's applied.
 *
 * Hermes doesn't say it outright. A reply carries its discussion (`discussion_event_id`, the
 * message that started it) and its round (`round_index`). A first-round reply answers the
 * discussion's message; a later one answers the newest reply from the round before that
 * @mentioned it, which is what put it in the round, and otherwise the discussion's message too.
 * A quote is only shown where it isn't plain from the order: when something other than another
 * answer to the same message came between the two.
 */
export class RoomReplies {
  private messages = new Map<string, Message>()
  /** Event IDs of the messages above, in the order they were shown. */
  private order: string[] = []
  readonly quotes = new Map<number, RoomReplyTo>()

  /** Your message, or a routine's post. */
  user(eventId: string, itemId: number, text: string) {
    this.record(eventId, { itemId, memberId: null, text, discussion: null, round: null, answers: null })
  }

  /** A member's reply. `mentions(text)` says whether a message's text @mentions this member. */
  member(eventId: string, itemId: number, memberId: string, text: string, discussion: string | null, round: number | null, mentions: (text: string) => boolean) {
    const answers = this.original(discussion, round, mentions)
    this.record(eventId, { itemId, memberId, text, discussion, round, answers })
    if (answers === null) return
    const answered = this.messages.get(answers)
    const start = this.order.indexOf(answers)
    if (!answered || start < 0) return
    // Shown right above, or after only other answers to it: the order says it already.
    const between = this.order.slice(start + 1, -1)
    if (between.every((id) => this.messages.get(id)?.answers === answers)) return
    this.quotes.set(itemId, { itemId: answered.itemId, memberId: answered.memberId, text: readable(answered.text) })
  }

  private original(discussion: string | null, round: number | null, mentions: (text: string) => boolean): string | null {
    if (discussion === null) return null
    if (round !== null && round > 0) {
      for (let index = this.order.length - 1; index >= 0; index--) {
        const id = this.order[index]
        const message = this.messages.get(id)
        if (message && message.memberId !== null && message.discussion === discussion && message.round === round - 1 && mentions(message.text)) return id
      }
    }
    return this.messages.has(discussion) ? discussion : null
  }

  private record(eventId: string, message: Message) {
    if (!this.messages.has(eventId)) this.order.push(eventId)
    this.messages.set(eventId, message)
  }
}

/**
 * How the gateway files an upload. It checks the bytes: an image must really be one of its image
 * types and a PDF a PDF, and anything it calls text must read as text. Whatever doesn't match goes
 * as a plain file, which it takes as it is.
 */
export interface RoomUpload {
  kind: RoomFileKind
  name: string
  mime: string
}

export function roomUpload(name: string, bytes: Uint8Array): RoomUpload {
  // A bare name, as the gateway wants: no slashes or line breaks.
  const cleaned = name
    .split(/[/\\\n\r\0]/)
    .join('-')
    .trim()
  const shown = cleaned === '' || cleaned === '.' || cleaned === '..' ? 'file' : [...cleaned].slice(0, 255).join('')
  const image = imageType(bytes)
  if (image) return { kind: 'image', name: shown, mime: image }
  if (startsWith(bytes, ascii('%PDF-'))) return { kind: 'pdf', name: shown, mime: 'application/pdf' }
  const dot = shown.lastIndexOf('.')
  const declared = dot > 0 ? declaredTypes[shown.slice(dot + 1).toLowerCase()] : undefined
  let mime: string
  if (declared === undefined) mime = readsAsText(bytes) ? 'text/plain' : 'application/octet-stream'
  else if (declared.startsWith('image/') || declared === 'application/pdf') mime = 'application/octet-stream'
  else if (declared.startsWith('text/')) mime = readsAsText(bytes) ? declared : 'application/octet-stream'
  else mime = declared
  return { kind: 'file', name: shown, mime }
}

/** What a file's extension declares, as UTType's `preferredMIMEType` would for the common ones. */
const declaredTypes: Record<string, string> = {
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  xml: 'application/xml',
  json: 'application/json',
  yaml: 'application/yaml',
  yml: 'application/yaml',
  zip: 'application/zip',
  gz: 'application/gzip',
  tar: 'application/x-tar',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  mov: 'video/quicktime'
}

const ascii = (text: string) => [...text].map((character) => character.charCodeAt(0))

function startsWith(bytes: Uint8Array, prefix: number[], at = 0): boolean {
  return bytes.length >= at + prefix.length && prefix.every((byte, index) => bytes[at + index] === byte)
}

/** The image types the gateway recognises from their first bytes (`_sniff_known_mime`). */
export function imageType(bytes: Uint8Array): string | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'))) return 'image/gif'
  if (startsWith(bytes, ascii('BM'))) return 'image/bmp'
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'image/webp'
  return null
}

function readsAsText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return true
  } catch {
    return false
  }
}
