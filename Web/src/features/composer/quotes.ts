/**
 * Port of UsualUI/Thread/QuotedMessage.swift's `QuotedMessage` (the value, not its chips), on the
 * draft's own `DraftQuote` so a quote waits in the draft as its text does.
 *
 * A message you're replying to, or words you picked from one: shown above the message box, then
 * sent as `>` quote lines, each with your answer to it under it, before the rest of your text. In a
 * room the reply also @mentions the author, so only it answers.
 */
import { splitAttachments } from '@/model/chat/attachment'
import { fromRoutine } from '@/model/chat/gatewayTurn'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { parseWidgetDirective } from '@/model/chat/widgetDirective'
import type { DraftQuote } from '@/model/drafts'

const excerptLimit = 200

function shortened(flat: string): string {
  const characters = [...flat]
  return characters.length > excerptLimit ? characters.slice(0, excerptLimit).join('') + '…' : flat
}

/** `[[audio_as_voice]]` and `[[as_document]]`: how Hermes asks for a file to be delivered, never shown (Markdown.swift). */
function isDeliveryMarker(line: string): boolean {
  const trimmed = line.trim()
  return trimmed === '[[audio_as_voice]]' || trimmed === '[[as_document]]'
}

/** Inline Markdown as it reads: links by their words, no emphasis or code marks. */
function inlinePlain(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|\W)[*_]([^*_\s][^*_]*?)[*_](?=\W|$)/g, '$1$2')
}

/** A table's line under its header: cells of dashes, each maybe with a colon at either end. */
function isTableSeparator(line: string): boolean {
  return line.includes('|') && /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/.test(line)
}

/**
 * `lines` without their tables' rows (a header, its `|---|` line and the rows under it), and the
 * first table's header cells that have words. Pipes in a code block stay.
 */
function withoutTables(lines: readonly string[]): { lines: string[]; headers: string[] } {
  const kept: string[] = []
  let headers: string[] = []
  let inFence = false
  let inTable = false
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) inFence = !inFence
    if (inTable && !inFence && trimmed.includes('|')) continue
    inTable = false
    const header = kept.at(-1)
    if (!inFence && isTableSeparator(trimmed) && header?.includes('|')) {
      kept.pop()
      if (headers.length === 0) headers = header.split('|').map((cell) => cell.trim()).filter((cell) => cell !== '')
      inTable = true
      continue
    }
    kept.push(line)
  }
  return { lines: kept, headers }
}

/**
 * Who a message is from and its words, for Reply's quote; `null` for lines that aren't anyone's
 * words. A message of yours goes without the quotes it was sent with: replying to your own answer
 * quoted the message you had answered, which read as a reply to that one.
 */
export function quoted(item: TranscriptItem, agentName: string): { author: string; text: string } | null {
  const { content } = item
  switch (content.kind) {
    case 'user': {
      const words = splitQuotes(content.text).text
      return { author: 'You', text: words.trim() === '' ? content.text : words }
    }
    case 'assistant':
      return { author: agentName, text: content.text }
    case 'routine':
      return { author: fromRoutine(content.name), text: content.output }
    case 'background':
      return { author: agentName, text: content.result }
    default:
      return null
  }
}

/** A whole message you reply to: one line of its plain words. */
export function quoteOfMessage(author: string, text: string, mention: string | null = null): DraftQuote {
  // Plain words: no attachment, `MEDIA:`, widget or table lines, no Markdown marks.
  const kept = splitAttachments(text)
    .text.split(/\r?\n/)
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('MEDIA:') && !isDeliveryMarker(line) && parseWidgetDirective(line) === null)
  // A message that's only a table is quoted as its columns' names.
  const { lines, headers } = withoutTables(kept)
  const excerpt = shortened(inlinePlain(lines.length > 0 ? lines.join(' ') : headers.join(', ')))
  return { author, excerpt, mention, lines: [excerpt], note: '' }
}

/** Part of a message you selected, kept whole and line by line: you picked those words. */
export function quoteOfSelection(author: string, selection: string, mention: string | null = null, note = ''): DraftQuote {
  const lines = selection
    .split(/\r?\n|\r/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
  return { author, excerpt: shortened(lines.join(' ')), mention, lines, note: note.trim() }
}

/** What you said to a quote, without the spaces around it. */
export function quoteReply(quote: DraftQuote): string {
  return quote.note.trim()
}

/** The same words from the same author, whatever you said to them. */
export function isSameQuote(lhs: DraftQuote, rhs: DraftQuote): boolean {
  return lhs.author === rhs.author && (lhs.mention ?? null) === (rhs.mention ?? null) && JSON.stringify(lhs.lines) === JSON.stringify(rhs.lines)
}

/** Adds a quote after the ones waiting. The same words twice are one quote, and what you said to them the second time replaces what you said the first. */
export function addingQuote(quotes: readonly DraftQuote[], quote: DraftQuote): DraftQuote[] {
  const index = quotes.findIndex((item) => isSameQuote(item, quote))
  if (index < 0) return [...quotes, quote]
  if (quoteReply(quote) === '') return [...quotes]
  return quotes.map((item, place) => (place === index ? { ...item, note: quoteReply(quote) } : item))
}

/** You answered at least one quote, so there's a message even with the box empty. */
export function hasReplies(quotes: readonly DraftQuote[]): boolean {
  return quotes.some((quote) => quoteReply(quote) !== '')
}

/** Its `>` lines, the author's name on the first, then your answer to it. */
function block(quote: DraftQuote): string {
  const lines = quote.lines.map((line, index) => (index === 0 ? `> ${quote.author}: ${line}` : `> ${line}`))
  const reply = quoteReply(quote)
  return lines.join('\n') + (reply === '' ? '' : '\n\n' + reply)
}

/** Your message with the quotes in front, a blank line between them so each stays its own. In a room it addresses each quoted member once. */
export function quotedMessage(quotes: readonly DraftQuote[], text: string): string {
  if (quotes.length === 0) return text
  const mentions: string[] = []
  for (const quote of quotes) if (quote.mention && !mentions.includes(quote.mention)) mentions.push(quote.mention)
  const reply = [...mentions.map((mention) => '@' + mention), ...(text === '' ? [] : [text])].join(' ')
  return [...quotes.map(block), ...(reply === '' ? [] : [reply])].join('\n\n')
}

/** A sent message in the order it reads: quotes (each run of `> ` lines on one line) and your words between and after them. */
export type MessagePart = { kind: 'quote'; text: string } | { kind: 'text'; text: string }

/** `> Name: words`, as `block` writes a quote's first line. */
function startsQuote(line: string): boolean {
  return /^> [^:]{1,80}: .*$/.test(line)
}

const isBlank = (line: string) => line.trim() === ''

/** Only a message that starts with a quote has any, and only `> Name: ` starts one, so a Markdown quote of your own in the middle stays your words. */
export function messageParts(text: string): MessagePart[] {
  const lines = text.split('\n')
  const first = lines.find((line) => !isBlank(line))
  if (first === undefined || !startsQuote(first)) return text === '' ? [] : [{ kind: 'text', text }]
  const parts: MessagePart[] = []
  let words: string[] = []
  const endWords = () => {
    const joined = words.join('\n').trim()
    if (joined !== '') parts.push({ kind: 'text', text: joined })
    words = []
  }
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    // A quote follows a blank line, or starts the message.
    if (startsQuote(line) && (words.length === 0 || isBlank(words[words.length - 1]))) {
      endWords()
      const quoted: string[] = []
      while (index < lines.length && lines[index].startsWith('> ')) quoted.push(lines[index++].slice(2))
      parts.push({ kind: 'quote', text: quoted.join(' ') })
    } else {
      words.push(line)
      index++
    }
  }
  endWords()
  return parts
}

/** The quotes in a sent message, and your words around them, one after another. */
export function splitQuotes(text: string): { quotes: string[]; text: string } {
  const parts = messageParts(text)
  const quotes = parts.flatMap((part) => (part.kind === 'quote' ? [part.text] : []))
  if (quotes.length === 0) return { quotes: [], text }
  return { quotes, text: parts.flatMap((part) => (part.kind === 'text' ? [part.text] : [])).join('\n\n') }
}
