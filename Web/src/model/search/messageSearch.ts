/**
 * Port of HermesKit/Search/MessageSearch.swift: what a search looks for, a message that matches it
 * (`MessageHit`), and each chat's messages ready to search (`MessageIndex`).
 */
import { plainMessage } from '@/model/chat/attachment'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

/** Who wrote a message that matches. */
export type HitAuthor =
  | { kind: 'you' }
  /** The chat's Bot. */
  | { kind: 'agent' }
  /** A room member, by the name the sidebar gives it. */
  | { kind: 'member'; name: string }

/** Where a word falls in a snippet, in UTF-16 code units, end excluded. */
export interface TextRange {
  start: number
  end: number
}

/** A message that matches a search, in one chat or room. */
export interface MessageHit {
  contactId: string
  /**
   * The transcript item to scroll to, or `null` for a message the gateway found in history this
   * browser hasn't loaded: `MessageSearcher.locate` loads the chat and finds it.
   */
  itemId: number | null
  author: HitAuthor
  /** When it was said, in ms, when known. The gateway doesn't say for the messages it finds. */
  date: number | null
  /** One line of the message around its first match, as plain text. */
  snippet: string
  /** Where the query's words are in `snippet`. */
  matches: TextRange[]
  /** @internal The gateway's snippet as folded words, to find the message once its chat is loaded. */
  needle: string[]
}

/** Found by the gateway in history this browser hasn't loaded. */
export function isEarlier(hit: MessageHit): boolean {
  return hit.itemId === null
}

/** The gateway reports one match per chat, so a chat has at most one hit without an item. */
export function hitId(hit: MessageHit): string {
  return hit.itemId === null ? `${hit.contactId}#earlier` : `${hit.contactId}#${hit.itemId}`
}

/** Where a search result is, once its chat has loaded. */
export type MessageLocation = { kind: 'item'; itemId: number } | { kind: 'unavailable'; reason: string }

// MARK: - Folding

/** Text folded as Foundation's case-, accent- and width-insensitive compare does, and where each folded unit came from. */
interface Folded {
  text: string
  /** For each code unit of `text`, where the character it came from starts in the original. */
  starts: number[]
  /** …and where that character ends. */
  ends: number[]
}

const foldedCharacters = new Map<string, string>()

function foldCharacter(character: string): string {
  let folded = foldedCharacters.get(character)
  if (folded === undefined) {
    // NFKD splits accents off and turns full-width forms into plain ones; the marks go.
    folded = character.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    if (foldedCharacters.size < 4096) foldedCharacters.set(character, folded)
  }
  return folded
}

export function foldMapped(text: string): Folded {
  let folded = ''
  const starts: number[] = []
  const ends: number[] = []
  let index = 0
  for (const character of text) {
    const next = index + character.length
    const piece = foldCharacter(character)
    for (let unit = 0; unit < piece.length; unit += 1) {
      starts.push(index)
      ends.push(next)
    }
    folded += piece
    index = next
  }
  return { text: folded, starts, ends }
}

/** `text` ignoring case, accents and width, for comparing. */
export function fold(text: string): string {
  return foldMapped(text).text
}

/** Every place `words` appear in `text`, ignoring case and accents, in order. */
function rangesOf(words: readonly string[], text: string): TextRange[] {
  const mapped = foldMapped(text)
  const ranges: TextRange[] = []
  for (const word of words) {
    let from = 0
    for (;;) {
      const found = mapped.text.indexOf(word, from)
      if (found < 0) break
      ranges.push({ start: mapped.starts[found], end: mapped.ends[found + word.length - 1] })
      from = found + word.length
    }
  }
  return ranges.sort((a, b) => a.start - b.start)
}

/** Where the first of `words` to appear starts in `text`; 0 when none does. */
function firstMatch(words: readonly string[], text: string): number {
  const mapped = foldMapped(text)
  let first: number | null = null
  for (const word of words) {
    const found = mapped.text.indexOf(word)
    if (found >= 0 && (first === null || mapped.starts[found] < first)) first = mapped.starts[found]
  }
  return first ?? 0
}

/** `index` moved off the second half of a surrogate pair, so a cut never splits an emoji. */
function safeIndex(text: string, index: number): number {
  const code = text.charCodeAt(index)
  return code >= 0xdc00 && code <= 0xdfff ? index + 1 : index
}

// MARK: - The search

/** What a search looks for: every word of the query, in any order, ignoring case and accents. */
export class MessageSearch {
  /** Shorter queries match too much to be worth showing. */
  static readonly minimumLength = 2
  /** A match this far in still shows in a narrow row, so the snippet starts at the beginning. */
  private static readonly reach = 40
  /** Characters kept before a match further in. */
  private static readonly lead = 24
  /** More than a row shows; the row cuts it off. */
  private static readonly length = 160

  private constructor(
    /** The query's words, folded. */
    readonly words: readonly string[]
  ) {}

  /** `null` when the query is too short to search messages with. */
  static parse(query: string): MessageSearch | null {
    const trimmed = query.trim()
    if (Array.from(trimmed).length < MessageSearch.minimumLength) return null
    const words = fold(trimmed)
      .split(/\s+/u)
      .filter((word) => word !== '')
    return words.length ? new MessageSearch(words) : null
  }

  /** Whether a message folded with `fold` holds every word. */
  matches(folded: string): boolean {
    return this.words.every((word) => folded.includes(word))
  }

  /** The part of `plain` around the query's first word to appear, and where each word falls in it. */
  snippet(plain: string): { text: string; matches: TextRange[] } {
    const first = firstMatch(this.words, plain)
    // From the start when the match is close to it; else a little of what comes before, from a word.
    let start = 0
    if (first > MessageSearch.reach) {
      start = first - MessageSearch.lead
      const space = plain.slice(start, first).indexOf(' ')
      if (space >= 0) start += space + 1
      start = safeIndex(plain, start)
    }
    const end = safeIndex(plain, Math.min(start + MessageSearch.length, plain.length))
    let text = plain.slice(start, end)
    if (start > 0) text = '…' + text
    if (end < plain.length) text += '…'
    return { text, matches: rangesOf(this.words, text) }
  }

  /** Where the query's words are in `text`, for a snippet that came from elsewhere. */
  rangesIn(text: string): TextRange[] {
    return rangesOf(this.words, text)
  }
}

// MARK: - The index

export type IndexedAuthor = { kind: 'you' } | { kind: 'agent' } | { kind: 'member'; id: string }

export interface IndexedMessage {
  itemId: number
  author: IndexedAuthor
  date: number | null
  plain: string
  folded: string
}

/** Each chat's messages ready to search, rebuilt only when its transcript changes. */
export class MessageIndex {
  private entries = new Map<string, { signature: string; messages: IndexedMessage[] }>()

  /** `id`'s messages, oldest first: yours and the Bots' text, not tool steps or Hermes's notes. */
  messages(id: string, items: readonly TranscriptItem[]): IndexedMessage[] {
    // Enough to tell a transcript changed: items are appended, removed or renumbered, and the text
    // of a message never changes in place.
    const signature = `${items.length}:${items[0]?.id ?? ''}:${items[items.length - 1]?.id ?? ''}`
    const entry = this.entries.get(id)
    if (entry && entry.signature === signature) return entry.messages
    const messages: IndexedMessage[] = []
    for (const item of items) {
      const content = item.content
      let author: IndexedAuthor
      if (content.kind === 'user') author = { kind: 'you' }
      else if (content.kind === 'assistant') author = { kind: 'agent' }
      else if (content.kind === 'member') author = { kind: 'member', id: content.id }
      else continue
      // Searching what a reader sees keeps the snippet showing what matched.
      const plain = plainMessage(content.text)
      if (plain === '') continue
      messages.push({ itemId: item.id, author, date: item.date, plain, folded: fold(plain) })
    }
    this.entries.set(id, { signature, messages })
    return messages
  }

  /** Forgets chats that are gone. */
  keepOnly(ids: Set<string>) {
    for (const id of this.entries.keys()) if (!ids.has(id)) this.entries.delete(id)
  }
}
