/** A line's or paragraph's Markdown, read into the words it shows, each knowing where it was written: a table's cells are drawn from it, and Find marks its phrase by it. */
import { linkParts } from '@/features/thread/textLinks'

export interface Look {
  isBold?: boolean
  isItalic?: boolean
  isCode?: boolean
  isStruck?: boolean
  href?: string
}

export interface Piece {
  text: string
  look: Look
  /** Where its first character was written. */
  at: number
  /** Where all it belongs to was written, for what can be marked only whole: a link, code, an escaped character. */
  whole?: readonly [from: number, to: number]
}

/** Stands for a picture or a formula, which has no words. */
export const thing = '\uFFFC'

// Groups by number, in the order `read` takes them: Hermes leaves a match's `groups` out.
const pattern = new RegExp(
  [
    String.raw`\\([\\${'`'}*_~[\](){}#+\-.!|$<>=])`,
    String.raw`(${'`'}+)([\s\S]*?[^${'`'}])\2(?!${'`'})`,
    String.raw`(<br\s*/?>)`,
    String.raw`(!\[[^\]]*\]\([^)]*\))`,
    String.raw`(\$[^$\n]*[^\\$\n]\$)`,
    String.raw`\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^)]*["'])?\s*\)`,
    String.raw`<((?:https?://|mailto:)[^>\s]+)>`,
    String.raw`\*\*(?=\S)([\s\S]*?\S)\*\*(?!\*)`,
    String.raw`(?<![\p{L}\p{N}_])__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}_])`,
    String.raw`~~(?=\S)([\s\S]*?\S)~~`,
    String.raw`\*(?=[^\s*])([\s\S]*?[^\s*])\*(?!\*)`,
    String.raw`(?<![\p{L}\p{N}_])_(?=[^\s_])([\s\S]*?[^\s_])_(?![\p{L}\p{N}_])`
  ].join('|'),
  'gu'
)
const entities: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': '’', '&nbsp;': '\u00A0' }
const entity = /(&(?:amp|lt|gt|quot|#39|nbsp);)/
const decoded = (text: string) => text.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (found) => entities[found]!)

/** Where bold, slanted or struck words, or a link, were written, with their marks. */
export type Span = readonly [from: number, to: number]

/** `spans` gets where its styled words are, each before those inside it. */
export function inlinePieces(markdown: string, spans: Span[] = []): Piece[] {
  const pieces: Piece[] = []
  read(markdown, 0, {}, undefined, pieces, spans)
  return pieces
}

function read(markdown: string, start: number, look: Look, whole: Piece['whole'], pieces: Piece[], spans: Span[]) {
  const add = (text: string, at: number, more: Look = {}, own?: Piece['whole']) => {
    if (text !== '') pieces.push({ text, look: { ...look, ...more }, at, whole: whole ?? own })
  }
  const words = (text: string, at: number) => {
    let from = at
    for (const part of text.split(entity)) {
      add(entities[part] ?? part, from, {}, entities[part] ? [from, from + part.length] : undefined)
      from += part.length
    }
  }
  const plain = (text: string, at: number) => {
    if (look.href !== undefined) return words(text, at)
    let from = at
    for (const part of linkParts(text)) {
      if (part.kind === 'link') add(decoded(part.text), from, { href: decoded(part.href) }, [from, from + part.text.length])
      else words(part.text, from)
      from += part.text.length
    }
  }
  let from = 0
  for (const match of markdown.matchAll(pattern)) {
    plain(markdown.slice(from, match.index), start + from)
    const at = start + match.index
    from = match.index + match[0].length
    const all: Piece['whole'] = [at, start + from]
    const [, escaped, ticks, code, line, picture, math, label, to, address, strong, strong2, struck, em, em2] = match
    if (to !== undefined || (strong ?? strong2 ?? struck ?? em ?? em2) !== undefined) spans.push(all)
    if (escaped !== undefined) add(escaped, at, {}, all)
    else if (code !== undefined) {
      const isSpaced = /^ .* $/.test(code) && code.trim() !== ''
      add(isSpaced ? code.slice(1, -1) : code, at + ticks!.length + (isSpaced ? 1 : 0), { isCode: true }, all)
    } else if (line !== undefined) add('\n', at, {}, all)
    else if (picture !== undefined || math !== undefined) add(thing, at, {}, all)
    else if (to !== undefined) read(label!, at + 1, { ...look, href: to }, whole ?? all, pieces, spans)
    else if (address !== undefined) add(address.replace('mailto:', ''), at + 1, { href: address }, all)
    else if (strong ?? strong2) read((strong ?? strong2)!, at + 2, { ...look, isBold: true }, whole, pieces, spans)
    else if (struck !== undefined) read(struck, at + 2, { ...look, isStruck: true }, whole, pieces, spans)
    else read((em ?? em2)!, at + 1, { ...look, isItalic: true }, whole, pieces, spans)
  }
  plain(markdown.slice(from), start + from)
}
