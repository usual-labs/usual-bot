/**
 * A long reply's shades on the phone (`useReplyShading`): what matters in ink, the rest in one grey. The
 * Markdown view can give words one colour of ours, its highlight, so the marks go into the Markdown as
 * Find's do (`==words==`). More greys need the view to change: docs/agents/decisions.md, "Reply shading".
 *
 * Sentences are found by their letters and digits, as the Mac's are (`shadeMarks.ts`), and when one can't be
 * found nothing is marked: a reply half shaded says the wrong lines matter.
 */
import { useSyncExternalStore } from 'react'
import { AccessibilityInfo } from 'react-native'
import type { Shading } from '@/features/thread/shadeMarks'
import type { ShadeFade } from '@/model/settings/labs'
import type { Theme } from '../theme'
import { type Span, inlinePieces } from './inline'
import { type Paragraph, paragraphsOf } from './paragraphs'

export interface Shaded {
  /** The Markdown, with what steps back marked. */
  text: string
  /** Links only where the words step back: each is drawn with a colour of its own. */
  links: ReadonlySet<string>
}

const isLetter = (character: string) => /[\p{L}\p{N}]/u.test(character)
const lettersOf = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '')

/** A paragraph's words as they're drawn, and which of them step back: `null` for what no sentence has. */
interface Drawn extends Paragraph {
  pieces: ReturnType<typeof inlinePieces>
  spans: Span[]
  words: string
  faded: Array<boolean | null>
}

/** `texts` are one piece of Markdown, in the parts its tables leave. `null` when a sentence isn't there. */
export function shadeWords(texts: readonly string[], { sentences, levels }: Shading): Shaded[] | null {
  if (texts.some(hasIndentedCode)) return null
  const drawn = texts.map((text) => paragraphsOf(text).map(read))
  const all = drawn.flat()
  let letters = ''
  const at: Array<[paragraph: Drawn, index: number]> = []
  for (const paragraph of all) {
    let index = 0
    for (const character of paragraph.words) {
      if (isLetter(character)) {
        letters += character
        for (let unit = 0; unit < character.length; unit++) at.push([paragraph, index + unit])
      }
      index += character.length
    }
  }
  let next = 0
  for (const [number, sentence] of sentences.entries()) {
    const said = lettersOf(sentence)
    const found = letters.indexOf(said, next)
    if (said === '' || found === -1) return null
    next = found + said.length
    const [paragraph, first] = at[found]!
    const [last, end] = at[next - 1]!
    if (paragraph !== last) return null
    // With the marks that touch it: a quote before it, a full stop after.
    let [from, to] = [first, end + 1]
    while (from > 0 && paragraph.faded[from - 1] === null && !/\s/.test(paragraph.words[from - 1]!)) from--
    while (to < paragraph.words.length && !/\s/.test(paragraph.words[to]!)) to++
    paragraph.faded.fill(levels[number] !== 'key', from, to)
  }
  const shaded: Shaded[] = []
  for (const [index, text] of texts.entries()) {
    const edits: Array<[at: number, mark: string]> = []
    for (const paragraph of drawn[index]!) {
      const marks = marksIn(paragraph)
      if (marks === null) return null
      for (const [from, to] of marks) edits.push([paragraph.places[from]!, '=='], [paragraph.places[to - 1]! + 1, '=='])
      // Its own equals signs would be read as marks too.
      for (const piece of paragraph.pieces) if (!piece.whole) for (const { index: sign } of piece.text.matchAll(/=/g)) edits.push([paragraph.places[piece.at + sign]!, '\\'])
    }
    shaded.push({ text: withEdits(text, edits), links: fadedLinks(drawn[index]!) })
  }
  return shaded
}

function read(paragraph: Paragraph): Drawn {
  const spans: Span[] = []
  const pieces = inlinePieces(paragraph.text, spans)
  const words = pieces.map(({ text }) => text).join('')
  return { ...paragraph, pieces, spans, words, faded: Array<boolean | null>(words.length).fill(null) }
}

/** Code by being set in, which marks would show in as they're written. Under a list item it's the item's own words. */
function hasIndentedCode(markdown: string): boolean {
  let [isAfterBlank, isInList] = [true, false]
  for (const line of markdown.split('\n')) {
    if (/^\s*(?:[-*+]|\d{1,9}[.)])\s/.test(line)) isInList = true
    else if (isAfterBlank && !isInList && /^(?: {4}| {0,3}\t)\s*\S/.test(line)) return true
    isAfterBlank = line.trim() === ''
    if (/^\S/.test(line) && !/^(?:[-*+]|\d{1,9}[.)])\s/.test(line)) isInList = false
  }
  return false
}

/**
 * The stretches to mark, whole bold words, links and code with them: a mark can't cross where those begin
 * and end. `null` when one would have to go where Markdown doesn't take it.
 */
function marksIn({ text, pieces, spans, faded }: Drawn): Array<[from: number, to: number]> | null {
  const starts: number[] = []
  let shown = 0
  for (const piece of pieces) {
    starts.push(shown)
    shown += piece.text.length
  }
  const stateOf = (from: number, to: number) => {
    const states = new Set(faded.slice(from, to).filter((state) => state !== null))
    return states.size === 0 ? null : states.size === 2 ? 'mixed' : states.has(true) ? 'faded' : 'ink'
  }
  // Outermost first.
  const all = spans
    .map((span) => {
      const inside = pieces.flatMap((piece, index) => (piece.at >= span[0] && piece.at < span[1] ? [index] : []))
      return { span, state: inside.length === 0 ? null : stateOf(starts[inside[0]!]!, starts[inside.at(-1)!]! + pieces[inside.at(-1)!]!.text.length) }
    })
    .sort((a, b) => a.span[0] - b.span[0] || b.span[1] - a.span[1])
  const marks: Array<{ from: number; to: number; within: Span | null }> = []
  const add = (from: number, to: number, within: Span | null) => {
    const last = marks.at(-1)
    if (last && last.within === within && (from <= last.to || text.slice(last.to, from).trim() === '')) last.to = Math.max(last.to, to)
    else marks.push({ from, to, within })
  }
  for (const [index, piece] of pieces.entries()) {
    const around = all.filter(({ span }) => piece.at >= span[0] && piece.at < span[1])
    const whole = around.findIndex(({ state }) => state === 'faded')
    if (whole !== -1) {
      add(...around[whole]!.span, around[whole - 1]?.span ?? null)
      continue
    }
    const from = starts[index]!
    const within = around.at(-1)?.span ?? null
    if (piece.whole) {
      // Code or an escaped character; a link that isn't all in grey stays as it is.
      if (!spans.includes(piece.whole) && stateOf(from, from + piece.text.length) === 'faded') add(...piece.whole, within)
      continue
    }
    for (let start = 0; start < piece.text.length; start++) {
      if (!faded[from + start]) continue
      let end = start
      while (end < piece.text.length && faded[from + end]) end++
      add(piece.at + start, piece.at + end, within)
      start = end
    }
  }
  for (const mark of marks) {
    while (/\s/.test(text[mark.from]!)) mark.from++
    while (/\s/.test(text[mark.to - 1]!)) mark.to--
  }
  // Just inside bold words that touch a letter, a mark would undo the bold.
  const touches = marks.some(({ from, to, within }) => within !== null && ((/^[*_~]+$/.test(text.slice(within[0], from)) && isLetter(text[within[0] - 1] ?? ' ')) || (/^[*_~]+$/.test(text.slice(to, within[1])) && isLetter(text[within[1]] ?? ' '))))
  return touches ? null : marks.map(({ from, to }) => [from, to])
}

function withEdits(text: string, edits: Array<[at: number, mark: string]>): string {
  let marked = ''
  let done = 0
  // Where a mark opens before an equals sign, its backslash comes after the mark: as they were added.
  for (const [at, mark] of edits.sort((a, b) => a[0] - b[0])) {
    marked += text.slice(done, at) + mark
    done = at
  }
  return marked + text.slice(done)
}

function fadedLinks(paragraphs: readonly Drawn[]): Set<string> {
  const states = new Map<string, boolean>()
  for (const { pieces, faded } of paragraphs) {
    let shown = 0
    for (const { text, look } of pieces) {
      if (look.href !== undefined) states.set(look.href, (states.get(look.href) ?? true) && faded.slice(shown, shown + text.length).includes(true))
      shown += text.length
    }
  }
  return new Set([...states].flatMap(([href, isFaded]) => (isFaded ? [href] : [])))
}

// MARK: The grey

/** How much of the ink is left: the Mac's `plain` (thread.css), which is its grey with two shades. */
const left: Record<ShadeFade, number> = { gentle: 0.73, medium: 0.59, strong: 0.46 }
const leftWithContrast = 0.72

export function fadedInk(theme: Theme, fade: ShadeFade, moreContrast: boolean): string {
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(theme.ink.slice(at, at + 2), 16))
  return `rgba(${red}, ${green}, ${blue}, ${moreContrast ? leftWithContrast : left[fade]})`
}

let moreContrast = false
const listeners = new Set<() => void>()
let isListening = false

/** iOS's Increase Contrast, asked for once there's something shaded. */
function followContrast(tell: () => void) {
  listeners.add(tell)
  if (!isListening) {
    isListening = true
    const set = (isOn: boolean) => {
      moreContrast = isOn
      for (const each of listeners) each()
    }
    void AccessibilityInfo.isDarkerSystemColorsEnabled().then(set, () => {})
    AccessibilityInfo.addEventListener('darkerSystemColorsChanged', set)
  }
  return () => void listeners.delete(tell)
}
const nothing = () => () => {}

export const useMoreContrast = (isShaded: boolean) => useSyncExternalStore(isShaded ? followContrast : nothing, () => moreContrast)
