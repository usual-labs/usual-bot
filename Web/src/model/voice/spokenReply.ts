/** Port of UsualUI/Call/SpokenReply.swift. */
import { parseWidgetDirective } from '@/model/chat/widgetDirective'

/** `[[audio_as_voice]]` and `[[as_document]]`: how Hermes asks for a file to be delivered, never said (Markdown.swift). */
function isDeliveryMarker(line: string): boolean {
  const trimmed = line.trim()
  return trimmed === '[[audio_as_voice]]' || trimmed === '[[as_document]]'
}

function isFence(line: string): boolean {
  return line.startsWith('```') || line.startsWith('~~~')
}

/** File and delivery lines, and the rules of tables and sections: nothing a voice would say. */
function isUnspoken(line: string): boolean {
  return (
    line.startsWith('MEDIA:') ||
    line.startsWith('@image:') ||
    line.startsWith('@file:') ||
    isDeliveryMarker(line) ||
    parseWidgetDirective(line) !== null ||
    !/[\p{L}\p{N}]/u.test(line)
  )
}

/** A table row as its cells with commas between; any other line unchanged. */
function cells(line: string): string {
  if (!line.startsWith('|') || !line.endsWith('|') || line.length < 2) return line
  return line
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim())
    .filter(Boolean)
    .join(', ')
}

/** Where the last sentence on a line ends (after its `.`, `!` or `?` and the space after it). */
function lastSentenceEnd(text: string): number | null {
  let found: number | null = null
  for (let index = 0; index < text.length - 1; index++) {
    if ('.!?'.includes(text[index]!) && text[index + 1] === ' ') found = index + 1
  }
  return found
}

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'sentence' }) : null

/** Sentences in one piece of plain text. */
export function splitSentences(text: string): string[] {
  const pieces = segmenter ? [...segmenter.segment(text)].map((part) => part.segment) : text.split(/(?<=[.!?])\s+/)
  return pieces.map((sentence) => sentence.trim()).filter(Boolean)
}

const rules: Array<[RegExp, string]> = [
  [/^\s{0,3}(#{1,6}|[-*+]|\d+[.)]|>)\s+/, ''],
  [/!?\[([^\]]*)\]\([^)]*\)/g, '$1'],
  [/https?:\/\/\S+/g, 'a link'],
  // A file's name, not the folders it's in.
  [/(?<![\w/.~])(?:~\/(?:[\w.@+-]+\/)*|(?:\/[\w.@+-]+)+\/)([\w.@+-]+)\/?/g, '$1'],
  [/(\*\*|__|\*|_|`|~~)/g, ''],
  [/\s+/g, ' ']
]

/**
 * Markdown as it would be read aloud: list and heading marks, emphasis and inline code marks
 * dropped, links read by their text, web addresses as "a link", file paths as the file's name.
 */
export function plainSpoken(markdown: string): string {
  let text = markdown
  for (const [pattern, template] of rules) text = text.replace(pattern, template)
  return text.trim()
}

/**
 * Cuts a reply that's still streaming into sentences to speak, as plain words: no Markdown marks,
 * no code, no file lines. Fed the whole reply so far each time; gives back only what's new.
 */
export class SpokenReply {
  /** Characters of the reply already handled. */
  private consumed = 0
  /** Text after the last complete sentence, waiting for more. */
  private pending = ''
  private inCode = false

  /** The new complete sentences in `reply`. With `final`, everything left goes out too. */
  sentences(reply: string, final: boolean): string[] {
    if (reply.length < this.consumed) return []
    this.pending += reply.slice(this.consumed)
    this.consumed = reply.length
    const out: string[] = []
    // Whole lines first: code fences and file lines are judged by line.
    let newline: number
    while ((newline = this.pending.indexOf('\n')) !== -1) {
      out.push(...this.line(this.pending.slice(0, newline)))
      this.pending = this.pending.slice(newline + 1)
    }
    // Then finished sentences on the line still arriving.
    if (!this.inCode && !final) {
      const end = lastSentenceEnd(this.pending)
      if (end !== null) {
        out.push(...splitSentences(plainSpoken(this.pending.slice(0, end))))
        this.pending = this.pending.slice(end)
      }
    }
    if (final) {
      out.push(...this.line(this.pending))
      this.pending = ''
    }
    return out
  }

  private line(line: string): string[] {
    const trimmed = line.trim()
    if (isFence(trimmed)) {
      this.inCode = !this.inCode
      return []
    }
    if (this.inCode || isUnspoken(trimmed)) return []
    return splitSentences(plainSpoken(cells(trimmed)))
  }
}

/** Whether any of `markdown` would be spoken: not a reply that's only code or a file. Cheap enough to ask for every message on screen. */
export function hasSpokenWords(markdown: string): boolean {
  let inCode = false
  for (const line of markdown.split('\n')) {
    const trimmed = line.trim()
    if (isFence(trimmed)) inCode = !inCode
    else if (!inCode && !isUnspoken(trimmed)) return true
  }
  return false
}
