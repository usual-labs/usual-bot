/**
 * Port of HermesKit/Search/FindPhrase.swift: what Find looks for in the open chat or room, the query
 * as one phrase, as a browser's Find does. The characters as typed, ignoring case, accents and
 * width as search across chats does (`fold`), where any run of white space in the query stands for
 * any run in the message, a line break included, and it may start or end inside a word. A blank
 * line ends the phrase. Search across chats (⌘K) keeps its own rule, every word in any order.
 */
import { foldMapped, MessageSearch, type TextRange } from '@/model/search/messageSearch'

/** A character that joins the one before it: an accent, a skin tone, a variation selector or a joiner. */
const joins = /^(?:\p{M}|\p{Emoji_Modifier}|\u200D)$/u
const lineBreak = /\r\n|[\n\r\u2028\u0085\v\f]/g

/** White space the phrase doesn't cross: a blank line, or a paragraph separator. */
function isBreak(gap: string): boolean {
  return gap.includes('\u2029') || (gap.match(lineBreak)?.length ?? 0) >= 2
}

/** `text` folded, each run of white space one space, or a line break where the phrase can't cross. */
function flattened(text: string): { text: string; starts: number[]; ends: number[] } {
  let flat = ''
  const starts: number[] = []
  const ends: number[] = []
  for (const part of text.matchAll(/\s+|\S+/gu)) {
    const from = part.index
    if (/^\s/u.test(part[0])) {
      flat += isBreak(part[0]) ? '\n' : ' '
      starts.push(from)
      ends.push(from + part[0].length)
      continue
    }
    const folded = foldMapped(part[0])
    flat += folded.text
    for (let unit = 0; unit < folded.text.length; unit += 1) {
      starts.push(from + folded.starts[unit])
      ends.push(from + folded.ends[unit])
    }
  }
  return { text: flat, starts, ends }
}

/** `text` folded as the phrase is, for `mayBeIn`. */
export const foldedSpaces = (text: string): string => flattened(text).text

export class FindPhrase {
  private constructor(
    /** The words folded and one space apart. */
    private readonly folded: string,
    /** The same, with its accents, skin tones and joiners, for telling "👍" from "👍🏽". */
    private readonly marks: string
  ) {}

  /** `null` when the query is too short to find with. */
  static parse(query: string): FindPhrase | null {
    const trimmed = query.trim()
    if (Array.from(trimmed).length < MessageSearch.minimumLength) return null
    const folded = flattened(trimmed.replace(/\s+/gu, ' ')).text
    return folded.trim() === '' ? null : new FindPhrase(folded, emojiMarks(trimmed))
  }

  /** Whether the phrase may be in a text folded with `foldedSpaces`: a quick first look. */
  mayBeIn(folded: string): boolean {
    return folded.includes(this.folded)
  }

  /** Whether the phrase is in `text`, a text a message draws on its own. */
  matches(text: string): boolean {
    return this.ranges(text, true).length > 0
  }

  /**
   * Every place the phrase is in `text`, in order and apart. `text` is what's drawn, its Markdown
   * already gone, so a phrase across bold and plain is whole. Half of a character that folds to two
   * ("ß") is no place: it couldn't be marked.
   */
  ranges(text: string, first = false): TextRange[] {
    const flat = flattened(text)
    const found: TextRange[] = []
    let from = 0
    for (;;) {
      const at = flat.text.indexOf(this.folded, from)
      if (at < 0) return found
      const last = at + this.folded.length - 1
      const start = flat.starts[at]
      const whole = (at === 0 || flat.starts[at - 1] !== start) && (last + 1 === flat.starts.length || flat.starts[last + 1] !== flat.starts[last])
      let end = flat.ends[last]
      // The accents on its last character are part of it; what else joins it makes it another one.
      for (const character of text.slice(end)) {
        if (!joins.test(character)) break
        end += character.length
      }
      if (whole && emojiMarks(text.slice(start, end)) === this.marks) {
        found.push({ start, end })
        if (first) return found
        from = last + 1
      } else {
        from = at + 1
      }
    }
  }
}

/** The skin tones and joiners in `text`: what folding drops or keeps that makes one emoji another. */
function emojiMarks(text: string): string {
  return Array.from(text)
    .filter((character) => /^(?:\p{Emoji_Modifier}|\u200D)$/u.test(character))
    .join('')
}

/** Where the phrase `query` is in `text`, to mark there: nothing for a query too short to find with. */
export function phraseRanges(query: string, text: string): TextRange[] {
  return FindPhrase.parse(query)?.ranges(text) ?? []
}
