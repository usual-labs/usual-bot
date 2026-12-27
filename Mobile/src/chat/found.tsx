/**
 * Find's phrase, marked where a message shows it: bright in the one it's at, paler in the others. A
 * reply is drawn by iOS from its Markdown, so there the marks go into the Markdown (`==words==`).
 */
import { createContext, type ReactNode, useContext, useMemo, useSyncExternalStore } from 'react'
import { type StyleProp, Text, type TextStyle } from 'react-native'
import { phraseRanges } from '@/model/search/findPhrase'
import type { Theme } from '../theme'
import { inlinePieces } from './inline'
import { PlaceContext } from './place'

export interface Found {
  phrase: string
  isCurrent: boolean
}

/** The message whose words these are, for Find. */
export const FoundIn = createContext<number | null>(null)

const nothing = () => () => {}

/** What Find found in the message this is in; `null` when it didn't, or Find is closed. */
export function useFound(): Found | null {
  const item = useContext(FoundIn)
  const finder = useContext(PlaceContext)?.finder
  const key = useSyncExternalStore(finder?.subscribe ?? nothing, () => {
    const mark = finder && item !== null ? finder.mark(item) : null
    return mark && `${mark}:${finder!.query}`
  })
  return useMemo(() => (key ? { phrase: key.slice(key.indexOf(':') + 1), isCurrent: key.startsWith('current') } : null), [key])
}

export const foundLook = (found: Found, theme: Theme) => (found.isCurrent ? { color: theme.findInk, backgroundColor: theme.findCurrent } : { backgroundColor: theme.findMatch })

/** `text` with the phrase marked; `from`: where it starts in the whole that was searched, whose places are `ranges`. */
export function markedText(text: string, from: number, ranges: readonly { start: number; end: number }[], look: StyleProp<TextStyle>): ReactNode {
  const inside = ranges.filter(({ start, end }) => start < from + text.length && end > from)
  if (inside.length === 0) return text
  const parts: ReactNode[] = []
  let at = 0
  for (const { start, end } of inside) {
    const [first, last] = [Math.max(0, start - from), Math.min(text.length, end - from)]
    if (first > at) parts.push(text.slice(at, first))
    parts.push(
      <Text key={first} style={look}>
        {text.slice(first, last)}
      </Text>
    )
    at = last
  }
  if (at < text.length) parts.push(text.slice(at))
  return parts
}

const opening = /^[ >]*(`{3,}|~{3,})/
/** What a line starts with that isn't drawn as its words. */
const lead = /^[ \t>]*(?:#{1,6}[ \t]+|(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/
/** Where one text ends and another starts, as Find counts them (`drawnTexts.ts`). */
const starts = /^[ \t>]*(?:#{1,6}|[-*+]|\d{1,9}[.)])[ \t]/

/** `markdown` with `phrase` marked in its paragraphs, list items and headings. A block of code can't be: the bar beside the message says it's in there. */
export function markFound(markdown: string, phrase: string): string {
  const marks: [from: number, to: number][] = []
  let paragraph = ''
  /** Where each character of `paragraph` was written. */
  let places: number[] = []
  const close = () => {
    if (paragraph !== '') marks.push(...marksIn(paragraph, places, phrase))
    paragraph = ''
    places = []
  }
  let fence: string | null = null
  let isFormula = false
  let wasQuoted = false
  let at = 0
  for (const line of markdown.split('\n')) {
    const from = at
    at += line.length + 1
    const mark = opening.exec(line)?.[1]
    if (fence !== null || mark) {
      if (fence === null) close()
      fence = fence === null ? mark! : mark?.startsWith(fence) ? null : fence
      continue
    }
    if (/^[ >]*\$\$\s*$/.test(line)) isFormula = !isFormula
    const isQuoted = /^\s*>/.test(line)
    if (isFormula || /^[ >]*(?:\$\$.*|-{3,}|\*{3,}|_{3,}|={3,}|)\s*$/.test(line) || isQuoted !== wasQuoted || starts.test(line)) close()
    wasQuoted = isQuoted
    if (isFormula || /^[ >]*\$\$/.test(line)) continue
    const skipped = lead.exec(line)![0].length
    if (skipped === line.length) continue
    if (paragraph !== '') {
      paragraph += '\n'
      places.push(from - 1)
    }
    paragraph += line.slice(skipped)
    for (let index = skipped; index < line.length; index++) places.push(from + index)
    if (/^[ \t>]*#/.test(line)) close()
  }
  close()
  let marked = ''
  let done = 0
  for (const [from, to] of marks) {
    marked += `${markdown.slice(done, from)}==${markdown.slice(from, to)}==`
    done = to
  }
  return marked + markdown.slice(done)
}

/** The stretches of the source the phrase is written in, whole links and code with it, none touching the next: a mark around bold words would cross theirs. */
function marksIn(paragraph: string, places: readonly number[], phrase: string): [number, number][] {
  const pieces = inlinePieces(paragraph)
  const ranges = phraseRanges(phrase, pieces.map(({ text }) => text).join(''))
  const stretches: [number, number][] = []
  let shown = 0
  for (const { text, at, whole } of pieces) {
    for (const { start, end } of ranges) {
      let [from, to] = [Math.max(start, shown) - shown, Math.min(end, shown + text.length) - shown]
      // A mark has to start and end on a letter.
      while (from < to && /\s/.test(text[from]!)) from++
      while (from < to && /\s/.test(text[to - 1]!)) to--
      if (from >= to) continue
      const next: [number, number] = whole ? [whole[0], whole[1]] : [at + from, at + to]
      const last = stretches.at(-1)
      if (last && next[0] <= last[1]) last[1] = Math.max(last[1], next[1])
      else stretches.push(next)
    }
    shown += text.length
  }
  return stretches.map(([from, to]) => [places[from]!, places[to - 1]! + 1])
}
