/**
 * Port of HermesKit/Chat/Attachment.swift, and MessageSearch.plain from Search/MessageSearch.swift.
 *
 * A file to send with a message: an image the Bot looks at, or any other file it can open with its
 * tools. The browser hands one over as a `File` or `Blob`; `bytes` are read when it's sent.
 */
import { parseWidgetDirective } from '@/model/chat/widgetDirective'
import { withoutSpeechPaths } from '@/model/chat/spokenAudio'

export type AttachmentKind = 'image' | 'file'

/** A file picked or dropped for the next message. */
export interface Attachment {
  id: string
  name: string
  /** The file's bytes, read once; `size` without reading them. */
  data: Blob
  /** A marked-up picture's pin notes, in pin order, sent with it as text (`pictureNotesMessage`). */
  notes?: string[]
}

/** Image types the gateway accepts as images. Others, HEIC included, go as files. */
export const imageExtensions = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'])

function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase()
}

export function attachmentKind(attachment: Pick<Attachment, 'name'>): AttachmentKind {
  return imageExtensions.has(extensionOf(attachment.name)) ? 'image' : 'file'
}

/** The gateway's cap for images; files get the same room as its largest upload (PDFs). */
export function sizeLimit(attachment: Pick<Attachment, 'name'>): number {
  return attachmentKind(attachment) === 'image' ? 25 * 1024 * 1024 : 50 * 1024 * 1024
}

export function isTooLarge(attachment: Attachment): boolean {
  return attachment.data.size > sizeLimit(attachment)
}

export class AttachmentTooLarge extends Error {
  constructor(readonly limit: number) {
    super(`It’s over the ${Math.floor(limit / 1024 / 1024)} MB limit.`)
  }
}

/** An attachment as a sent message names it: an `@image:` or `@file:` line after the text, which is also how the gateway's history shows them. */
export interface AttachmentRef {
  kind: AttachmentKind
  /** The file's path on the gateway, absolute or relative to the chat's workspace. */
  path: string
}

export function refName(ref: AttachmentRef): string {
  return ref.path.slice(ref.path.lastIndexOf('/') + 1)
}

/** An image as `prompt.submit`'s `attachments` names it: only the gateway's image types get here. */
export function submittedImage(ref: AttachmentRef): { path: string; mime: string } {
  const ext = extensionOf(ref.path)
  return { path: ref.path, mime: `image/${ext === 'jpg' ? 'jpeg' : ext}` }
}

/** The line naming it, quoted the way Hermes reads references back (`format_reference_value`). */
export function refLine(ref: AttachmentRef): string {
  const prefix = ref.kind === 'image' ? '@image:' : '@file:'
  if (!/[\s()[\]{}<>"'`]/.test(ref.path)) return prefix + ref.path
  const quote = ['`', '"', "'"].find((mark) => !ref.path.includes(mark))
  return quote === undefined ? prefix + ref.path : prefix + quote + ref.path + quote
}

const legacyImagePrefix = '[Image attached at:'
/** Hermes's text-only copy of a message adds one per image it carried. */
const imagePlaceholder = '[screenshot]'
/** What Hermes writes when an image comes with no words (`image_routing.py`). */
const emptyCaption = 'What do you see in this image?'

/** Reads one `@image:` or `@file:` line, or Hermes's older `[Image attached at: <path>]`; `null` for anything else. */
export function parseRefLine(text: string): AttachmentRef | null {
  const line = text.replace(/^[ \t]+|[ \t]+$/g, '')
  if (line.startsWith(legacyImagePrefix) && line.endsWith(']')) {
    const path = line.slice(legacyImagePrefix.length, -1).trim()
    return path === '' ? null : { kind: 'image', path }
  }
  let kind: AttachmentKind
  let value: string
  if (line.startsWith('@image:')) [kind, value] = ['image', line.slice('@image:'.length)]
  else if (line.startsWith('@file:')) [kind, value] = ['file', line.slice('@file:'.length)]
  else return null
  let path = value
  const first = path[0]
  if (first !== undefined && '`"\''.includes(first) && path.length > 1 && path[path.length - 1] === first) path = path.slice(1, -1)
  else if (/\s/.test(path)) return null
  return path === '' ? null : { kind, path }
}

/** Splits the attachment lines off the end of a message: what you wrote, and what you sent with it. */
export function splitAttachments(message: string): { text: string; attachments: AttachmentRef[] } {
  const lines = message.split('\n')
  const attachments: AttachmentRef[] = []
  while (lines.length > 0) {
    const last = lines[lines.length - 1]
    const trimmed = last.replace(/^[ \t]+|[ \t]+$/g, '')
    const ref = parseRefLine(last)
    if (ref) attachments.unshift(ref)
    else if (trimmed === imagePlaceholder) {
      // Dropped only alongside an image: the guard below keeps a message that has none.
    } else if (trimmed !== '' || attachments.length === 0) break
    lines.pop()
  }
  if (attachments.length === 0) return { text: message, attachments: [] }
  const text = lines.join('\n').trim()
  const captionOnly = text === emptyCaption && attachments.some((ref) => ref.kind === 'image')
  return { text: captionOnly ? '' : text, attachments }
}

/** A message's words alone, for search and one-line previews: no attachments, quotes, widgets, voice files or Markdown marks, links by their words and a table's cells between dots. */
export function plainMessage(text: string): string {
  const lines = splitAttachments(text).text.split(/\r?\n/).filter((line) => line !== '')
  // A reply's quote is another message, which has its own hit.
  while (lines.length > 0 && lines[0].startsWith('> ')) lines.shift()
  const words = lines.flatMap((raw) => {
    let line = withoutSpeechPaths(raw.replace(/^[ \t]+|[ \t]+$/g, ''))
    if (line === null || line.startsWith('MEDIA:') || parseWidgetDirective(line) !== null) return []
    for (const mark of ['#', '>', '- ', '* ', '+ ']) {
      while (line.startsWith(mark)) line = line.slice(mark.length)
      line = line.replace(/^[ \t]+|[ \t]+$/g, '')
    }
    // A table's cells between dots, and not the line under its header.
    if (line.startsWith('|')) {
      const cells = line
        .split('|')
        .map((cell) => cell.trim())
        .filter((cell) => cell !== '')
      if (cells.every((cell) => /^[-:]+$/.test(cell))) return []
      line = cells.join(' · ')
    }
    // A link by its words.
    if (line.includes('](')) line = line.replace(/\[([^\]]*)\]\([^)\s]*\)/g, '$1')
    for (const mark of ['**', '__', '~~', '`']) line = line.split(mark).join('')
    return line === '' ? [] : [line]
  })
  return words.join(' ').split(/\s+/).filter(Boolean).join(' ')
}
