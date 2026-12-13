/**
 * Port of HermesKit/Search/ChatFind.swift: finding words in the open chat or room, and the message
 * a quote or a pin points at. It reads the same text as search across chats (`plainMessage`):
 * yours and the Bots', not tool steps, command output or Hermes's notes, and not a reply's quote,
 * which is another message.
 */
import { plainMessage } from '@/model/chat/attachment'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { fold, MessageSearch } from '@/model/search/messageSearch'

/** What Find looks in: the message as a reader sees it, on one line. `null` for what it skips. */
export function findPlain(item: TranscriptItem): string | null {
  const content = item.content
  if (content.kind !== 'user' && content.kind !== 'assistant' && content.kind !== 'member') return null
  const plain = plainMessage(content.text)
  return plain === '' ? null : plain
}

/** One chat's messages ready to search, built again only when its transcript changes. */
export class ChatFindIndex {
  /** Enough to tell a transcript changed: the text of a message never changes in place. */
  private signature: string | null = null
  private messages: Array<{ id: number; folded: string }> = []

  /** The items holding every word of `query`, newest first: Find starts at the bottom of the chat, and each step goes further back. Empty for a query too short to search with. */
  matches(query: string, items: readonly TranscriptItem[]): number[] {
    const search = MessageSearch.parse(query)
    if (!search) return []
    const now = `${items.length}:${items[0]?.id ?? ''}:${items[items.length - 1]?.id ?? ''}`
    if (now !== this.signature) {
      this.signature = now
      this.messages = items.flatMap((item) => {
        const plain = findPlain(item)
        return plain === null ? [] : [{ id: item.id, folded: fold(plain) }]
      })
    }
    const found: number[] = []
    for (let index = this.messages.length - 1; index >= 0; index--) {
      if (search.matches(this.messages[index].folded)) found.push(this.messages[index].id)
    }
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
