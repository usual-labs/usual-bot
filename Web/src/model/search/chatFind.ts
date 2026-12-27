/**
 * Port of HermesKit/Search/ChatFind.swift: finding a phrase in the open chat or room, and the message
 * a quote or a pin points at. Find reads what each message draws (`drawnTexts`): yours and the
 * Bots', not tool steps, command output or Hermes's notes, and not a reply's quote, which is
 * another message. Quotes and pins read the same plain text as search across chats.
 */
import { plainMessage } from '@/model/chat/attachment'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { drawnTexts } from '@/model/search/drawnTexts'
import { FindPhrase, foldedSpaces } from '@/model/search/findPhrase'
import { fold } from '@/model/search/messageSearch'

/** A message as a reader sees it, on one line, for quotes, pins and the outline. `null` for what they skip. */
export function findPlain(item: TranscriptItem): string | null {
  const content = item.content
  if (content.kind !== 'user' && content.kind !== 'assistant' && content.kind !== 'member') return null
  const plain = plainMessage(content.text)
  return plain === '' ? null : plain
}

/**
 * One chat's messages ready to find in. Each message's texts are read once, and again only when it
 * changes: a chat's items change as a reply is written, and reading all of them again each time
 * would cost a long chat's Find a parse of every message.
 */
export class ChatFindIndex {
  private read = new Map<number, { content: TranscriptItem['content']; texts: string[]; folded: string[] }>()
  /** How many messages the last call read, rather than kept from before. */
  lastRead = 0

  /** The items holding the phrase `query` (`FindPhrase`) in one of the texts they draw, newest first: Find starts at the bottom of the chat, and each step goes further back. Empty for a query too short to find with. */
  matches(query: string, items: readonly TranscriptItem[], texts: (item: TranscriptItem) => string[] = drawnTexts): number[] {
    this.lastRead = 0
    const phrase = FindPhrase.parse(query)
    if (!phrase) return []
    const read: typeof this.read = new Map()
    const found: number[] = []
    for (let index = items.length - 1; index >= 0; index--) {
      const item = items[index]
      let known = this.read.get(item.id)
      if (!known || known.content !== item.content) {
        const drawn = texts(item)
        known = { content: item.content, texts: drawn, folded: drawn.map(foldedSpaces) }
        this.lastRead += 1
      }
      read.set(item.id, known)
      // The folded text first, which is quick; then where the phrase can be marked.
      if (known.folded.some((folded) => phrase.mayBeIn(folded)) && known.texts.some((text) => phrase.matches(text))) found.push(item.id)
    }
    this.read = read
    return found
  }
}

// MARK: - Quotes

/**
 * The message a quote in your message `itemId` came from: the newest one before it whose words hold
 * the quote's. A quote reads "Name: words", as the app sends it, cut at 200 characters with "…".
 * `null` when it isn't in what's loaded.
 */
export function quoteOriginal(quote: string, itemId: number | null, items: readonly TranscriptItem[]): number | null {
  let words = quote
  // The author's name, as a quote writes it: up to 80 characters without a colon.
  const colon = words.indexOf(': ')
  if (colon >= 0 && colon <= 80 && !words.slice(0, colon).includes(':')) words = words.slice(colon + 2)
  if (words.endsWith('…')) words = words.slice(0, -1)
  const needle = Array.from(letters(words)).slice(0, 80).join('')
  if (Array.from(needle).length < 3) return null
  const found = itemId === null ? -1 : items.findIndex((item) => item.id === itemId)
  const end = found < 0 ? items.length : found
  for (let index = end - 1; index >= 0; index--) {
    const text = quotable(items[index])
    if (text !== null && letters(text).includes(needle)) return items[index].id
  }
  return null
}

/** What a quote can be taken from: messages, and a routine's or background task's result. */
export function quotable(item: TranscriptItem): string | null {
  const content = item.content
  switch (content.kind) {
    case 'user':
    case 'assistant':
    case 'member':
      return plainMessage(content.text)
    case 'routine':
      return plainMessage(content.output)
    case 'background':
      return plainMessage(content.result)
    default:
      return null
  }
}

/** Only the letters and digits, folded: a quote's excerpt and the message it came from lose their Markdown differently, and this is what's left of both. */
export function letters(text: string): string {
  return fold(text).replace(/[^\p{L}\p{M}\p{N}]/gu, '')
}
