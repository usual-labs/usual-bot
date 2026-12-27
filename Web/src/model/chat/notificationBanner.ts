/**
 * Port of HermesKit/Chat/NotificationBanner.swift: a reply's first line, as a notification shows it.
 * `Integrations/usual-bot/plain.py`'s `banner` does the same for a push. Not for a question or an
 * approval: those keep `plainMarkdown` and the 240-character limit.
 */
import { inlineWords, plainMarkdown } from '@/model/chat/agentAlert'
import { parseWidgetDirective } from '@/model/chat/widgetDirective'

const limit = 140
/** What reads as one character, as Swift counts them: a letter with its marks, or joined emoji. `Intl.Segmenter` isn't on iPhone's engine. */
const oneCharacter = /[\s\S](?:\p{M}|\u200c|\p{Emoji_Modifier}|\u200d\p{Extended_Pictographic}|\u200d)*/gu
const abbreviations = new Set(['e.g', 'i.e', 'vs', 'etc'])

/** Lines with nothing to read: attachments, pictures, tables and rules. */
function isSkipped(line: string): boolean {
  if (parseWidgetDirective(line) !== null) return true
  if (/^(MEDIA:|@image:|@file:)/.test(line)) return true
  if (line.startsWith('![') && line.includes('](')) return true
  if (line.startsWith('|') || line.endsWith('|')) return true
  return [...line].every((character) => '-*_=|: '.includes(character))
}

function stripped(line: string): string {
  const text = line
    .replace(/^(>\s*)+/, '')
    .replace(/^(#{1,6}\s+|([-*+]|\d+\.)\s+)/, '')
    .replace(/^\[[ xX]\]\s+/, '')
  return inlineWords(text).split(/\s+/).filter(Boolean).join(' ')
}

/** The first sentence, when its end is far enough in and isn't an abbreviation, an initial or a version. */
function firstSentence(characters: string[]): string[] | null {
  for (const [index, mark] of characters.entries()) {
    const next = index + 1
    if ('。！？'.includes(mark)) {
      if (next >= 20) return characters.slice(0, next)
      continue
    }
    if (!'.!?'.includes(mark) || next < 20 || characters[next] !== ' ') continue
    const before = characters[index - 1]
    if (/\p{N}/u.test(before)) continue
    if (/\p{Lu}/u.test(before) && /\s/.test(characters[index - 2] ?? ' ')) continue
    const word = characters.slice(0, index).join('').trim().split(' ').pop() ?? ''
    if (abbreviations.has(word.toLowerCase())) continue
    return characters.slice(0, next)
  }
  return null
}

function shortened(line: string): string {
  const characters = line.match(oneCharacter) ?? []
  if (characters.length <= limit) return line
  const source = firstSentence(characters) ?? characters
  if (source.length <= limit) return source.join('')
  const head = source.slice(0, limit).join('')
  const space = head.search(/\s\S*$/)
  return (space > 0 ? head.slice(0, space).trim() : head) + '…'
}

/**
 * The first non-empty line that isn't a fence, a table row or rule, or an image or attachment
 * marker, with its Markdown marks off. Longer than 140 characters, its first sentence is kept when
 * one ends in time; otherwise the line is cut at a word and ends in `…`. A reply with no such line
 * falls back to all its words, under the same length.
 */
export function bannerText(markdown: string): string {
  let inFence = false
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('```') || line.startsWith('~~~')) {
      inFence = !inFence
      continue
    }
    if (inFence || line === '' || isSkipped(line)) continue
    const words = stripped(line)
    if (words !== '') return shortened(words)
  }
  return shortened(plainMarkdown(markdown))
}
