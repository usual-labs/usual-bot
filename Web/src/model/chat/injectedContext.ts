/**
 * Port of HermesKit/Chat/InjectedContext.swift.
 *
 * What Hermes adds to the end of a turn's message for the model alone: our plugin's
 * `<usual-bot-…>` lines and its own recalled memory. A text-only turn keeps it out of the message,
 * in the row's `api_content`; a turn with an image keeps it as a text part, which the stored row
 * flattens into the message's text after its `[Image attached at: …]` line (Hermes #71998). So
 * history can hand it back as if you'd written it.
 */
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
  return stripped ? text.replace(/\s+$/u, '') : message
}
