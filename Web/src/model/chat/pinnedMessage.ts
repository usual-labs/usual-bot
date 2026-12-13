/**
 * Port of HermesKit/Stores/PinnedMessage.swift: a message you pinned in a chat or room, kept in this
 * browser with the chat's draft (`ChatKeeps`): Hermes has no pins. It's found again by the gateway's
 * row when the message has one, and by its words and time otherwise: item IDs start again each time
 * a chat loads, and a message that arrived live has no row until the chat reloads.
 */
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { letters, quotable } from '@/model/search/chatFind'

export interface PinnedMessage {
  rowId: number | null
  /** ms since 1970. */
  date: number | null
  /** Its words, folded, letters and digits only (`letters`), at most 160 of them. */
  key: string
  /** Who wrote it: "You", the Bot or a room member. */
  author: string
  /** One line of it, for the pinned bar. */
  excerpt: string
}

/** A message with no words to show (only attachments) still has its raw text to tell it apart. */
function rawText(item: TranscriptItem): string | null {
  const content = item.content
  return content.kind === 'user' || content.kind === 'assistant' || content.kind === 'member' ? content.text : null
}

/** Pins `item`; `null` for what isn't a message. */
export function pinOf(item: TranscriptItem, author: string): PinnedMessage | null {
  const raw = quotable(item) ?? rawText(item)
  if (raw === null) return null
  const plain = raw === '' ? (rawText(item) ?? '') : raw
  const key = Array.from(letters(plain)).slice(0, 160).join('')
  if (key === '') return null
  const line = plain
    .split(/\r?\n/)
    .filter((part) => part !== '')
    .join(' ')
  const chars = Array.from(line)
  const excerpt = chars.length > 140 ? chars.slice(0, 140).join('') + '…' : line
  return { rowId: item.rowId, date: item.date, key, author, excerpt }
}

/** Messages and what a routine or background task sent, not tool lines or notices. */
export function canPin(item: TranscriptItem): boolean {
  return ['user', 'assistant', 'member', 'routine', 'background'].includes(item.content.kind)
}

/** Whether this pin is `item`: the same row, or the same words said within a few minutes of each other (a live message's arrival time against the gateway's time after a reload). */
export function isPinOf(pin: PinnedMessage, item: TranscriptItem): boolean {
  if (pin.rowId !== null && item.rowId !== null) return pin.rowId === item.rowId
  // The time first: it rules out nearly every message without reading its words.
  if (pin.date !== null && item.date !== null && Math.abs(pin.date - item.date) >= 300_000) return false
  return pinOf(item, pin.author)?.key === pin.key
}

/** The item it is among `items`, the newest if more than one could be; `null` when it isn't loaded here. */
export function pinItemId(pin: PinnedMessage, items: readonly TranscriptItem[]): number | null {
  if (pin.rowId !== null) {
    for (let index = items.length - 1; index >= 0; index--) if (items[index].rowId === pin.rowId) return items[index].id
  }
  for (let index = items.length - 1; index >= 0; index--) if (isPinOf(pin, items[index])) return items[index].id
  return null
}

export function samePin(a: PinnedMessage, b: PinnedMessage): boolean {
  return a.rowId === b.rowId && a.date === b.date && a.key === b.key && a.author === b.author && a.excerpt === b.excerpt
}
