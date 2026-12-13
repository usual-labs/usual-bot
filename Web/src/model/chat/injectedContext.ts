/**
 * Port of HermesKit/Chat/InjectedContext.swift.
 *
 * What Hermes adds to the end of a turn's message for the model alone: our plugin's
 * `<usual-bot-…>` lines and its own recalled memory. A text-only turn keeps it out of the message,
 * in the row's `api_content`; a turn with an image keeps it as a text part, which the stored row
 * flattens into the message's text after its `[Image attached at: …]` line (Hermes #71998). So
 * history can hand it back as if you'd written it.
 *
 * A message naming a file (`@file:`) also gets what Hermes read from it, after an
 * `--- Attached Context ---` line, and warnings after `--- Context Warnings ---`
 * (`agent/context_references.py`). Its row keeps them, so they go too.
 */
import { parseRefLine } from '@/model/chat/attachment'

const tags = ['usual-bot-voice', 'usual-bot-turn', 'usual-bot-context', 'memory-context']

/** Swift's `Character.isNewline`: a block starts on a line of its own. */
const isNewline = (character: string) => ['\n', '\r', '\u2028', '\u2029', '\u0085', '\u000b', '\u000c'].includes(character)

/** The message without the blocks Hermes added after it; unchanged when it has none. */
export function stripInjectedContext(message: string): string {
  let text = message
  let stripped = false
  for (;;) {
    const trimmed = text.replace(/\s+$/u, '')
    const tag = tags.find((name) => trimmed.endsWith(`</${name}>`))
    if (tag === undefined) break
    const open = trimmed.lastIndexOf(`<${tag}`)
    if (open < 0 || (open > 0 && !isNewline(trimmed[open - 1]))) break
    text = trimmed.slice(0, open)
    stripped = true
  }
  const kept = stripped ? text.replace(/\s+$/u, '') : message
  return withoutReferences(kept)
}

const attachedMarker = '--- Attached Context ---'
const warningsMarker = '--- Context Warnings ---'

/**
 * The message before Hermes's attached context and warnings. A file it names only there, as older
 * Hermes took the `@file:` out of the words, goes back on a line of its own.
 */
function withoutReferences(message: string): string {
  const attached = markerLine(attachedMarker, message) ?? markerLine(warningsMarker, message)
  if (attached === null) return message
  let text = message.slice(0, attached)
  const warnings = markerLine(warningsMarker, text)
  if (warnings !== null) text = text.slice(0, warnings)
  text = text.trim()
  const missing: string[] = []
  const lines: string[] = []
  let line = ''
  for (const character of message.slice(attached)) {
    if (isNewline(character)) {
      lines.push(line)
      line = ''
    } else line += character
  }
  lines.push(line)
  for (const line of lines) {
    const ref = fileReference(line)
    if (ref !== null && !text.includes(ref) && !missing.includes(ref)) missing.push(ref)
  }
  return [text, missing.join('\n')].filter((part) => part !== '').join('\n\n')
}

/** Where `marker` starts on a line of its own; Hermes puts it after a blank line. */
function markerLine(marker: string, text: string): number | null {
  let from = 0
  for (;;) {
    const found = text.indexOf(marker, from)
    if (found < 0) return null
    const end = found + marker.length
    const starts = found === 0 || isNewline(text[found - 1])
    const ends = end === text.length || isNewline(text[end])
    if (starts && ends) return found
    from = end
  }
}

/** The `@file:` a block of attached context starts with (`📄 @file:notes.md (120 tokens)`). */
function fileReference(line: string): string | null {
  const space = line.indexOf(' ')
  if (space < 0) return null
  const mark = [...line.slice(0, space)]
  const rest = line.slice(space + 1)
  // One character that isn't ASCII: the block's emoji.
  if (mark.length !== 1 || mark[0].charCodeAt(0) < 0x80 || !rest.startsWith('@file:')) return null
  const value = rest.slice('@file:'.length)
  const quote = value[0]
  let token: string
  const close = quote !== undefined && '`"\''.includes(quote) ? value.indexOf(quote, 1) : -1
  if (close > 0) token = rest.slice(0, '@file:'.length + close + 1)
  else token = /^\S*/.exec(rest)?.[0] ?? rest
  return parseRefLine(token) === null ? null : token
}
