/**
 * Port of UsualUI/Thread/PastedText.swift's `PastedText`.
 *
 * A long paste goes as a text file rather than into the box, where it would bury what you write
 * around it. The Bot still reads all of it: Hermes puts a text file's contents in the message, or
 * for a very long one says where it is to read.
 */
import { uuid } from '@/gateway/json'
import type { Attachment } from '@/model/chat/attachment'

/** Hermes's own desktop app makes a file of a paste over 3,000 characters (`large-paste.ts`), so the same paste goes the same way from both. */
export const pasteCharacterLimit = 3_000
/** The box shows 8 lines; 40 short ones, such as a log, bury it under 3,000 characters. */
export const pasteLineLimit = 40

const newline = /\r\n|\r|\n/g

/** Characters as a person counts them, near enough: code points, so an emoji is one. */
const characters = (text: string) => Array.from(text).length

export function isLongPaste(text: string): boolean {
  if (text.length > pasteCharacterLimit && characters(text) > pasteCharacterLimit) return true
  return (text.match(newline)?.length ?? 0) + 1 > pasteLineLimit
}

/**
 * Hermes's desktop app names a paste `pasted_content_<stamp>.txt` and shows it as pasted, so one
 * sent from either app reads as one in both. The gateway may add `-2` for a second.
 */
export function isPasted(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  return name.startsWith('pasted_content_') && name.endsWith('.txt')
}

/** A file's name as the app shows it: a paste by what it is rather than its generated name. */
export function shownFileName(name: string): string {
  return isPasted(name) ? 'Pasted text' : name
}

const two = (value: number) => String(value).padStart(2, '0')

/** What to call a paste's file: as Hermes's desktop app names one, in local time. */
export function pastedFileName(at = new Date()): string {
  const stamp = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`
  const tag = uuid().replace(/-/g, '').slice(0, 4).toLowerCase()
  return `pasted_content_${stamp}_${tag}.txt`
}

/** The paste as a file to send. */
export function pastedAttachment(text: string, at = new Date()): Attachment {
  return { id: uuid(), name: pastedFileName(at), data: new Blob([text], { type: 'text/plain' }) }
}

/** `message` with pastes back in it as text, after what you wrote, for when they can't go as files now. */
export function inlinePastes(message: string, pastes: readonly string[]): string {
  return [...(message.trim() === '' ? [] : [message]), ...pastes].join('\n\n')
}

/** The first line with words on it, and how big it is, for its chip. */
export function pasteSummary(text: string, bytes: number): { firstLine: string; size: string } {
  const first =
    text
      .split(newline)
      .map((line) => line.trim())
      .find((line) => line !== '') ?? ''
  const lines = text.split(newline).length
  return { firstLine: Array.from(first).slice(0, 120).join(''), size: `${lines === 1 ? '1 line' : `${lines} lines`}, ${byteCount(bytes)}` }
}

/** Sizes as the Mac's `ByteCountFormatter` writes a file's: 1,000 bytes to the KB. */
export function byteCount(bytes: number): string {
  if (bytes < 1000) return bytes === 1 ? '1 byte' : `${bytes} bytes`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1000
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit++
  }
  // The Mac shows whole KB, and one decimal from MB.
  const shown = unit === 0 ? Math.round(value).toLocaleString('en-US') : value.toLocaleString('en-US', { maximumFractionDigits: 1 })
  return `${shown} ${units[unit]}`
}
