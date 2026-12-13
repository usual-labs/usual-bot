/**
 * A message with parts, such as words and a picture, as Hermes stores it: `\0json:` and the parts
 * as JSON (`persistence/conversation/messages.py`, `CONTENT_JSON_PREFIX`). Hermes decodes it on the
 * way out, but a row can still come back encoded (`session_rules/turns.py` says when), and then
 * the history shows the raw JSON, a picture's base64 and all.
 *
 * The Mac app (HermesKit) doesn't decode it yet, so it shows that JSON too.
 */
const prefix = '\u0000json:'

/** The words of a message stored with parts, its text parts one after another; any other text unchanged. */
export function storedText(text: string): string {
  if (!text.startsWith(prefix)) return text
  const body = text.slice(prefix.length)
  let parts: unknown = null
  try {
    parts = JSON.parse(body)
  } catch {
    // Cut short, as a long row can be: the text parts that are whole, below.
  }
  if (Array.isArray(parts)) {
    return parts.flatMap((part) => (isTextPart(part) ? [part.text] : [])).join('\n\n')
  }
  const words: string[] = []
  // A part's `"text": "…"`; `"type": "text"` doesn't match, as no colon follows its value.
  for (const match of body.matchAll(/"text"\s*:\s*("(?:[^"\\]|\\.)*")/g)) {
    try {
      words.push(JSON.parse(match[1]) as string)
    } catch {
      // Not a whole string: left out.
    }
  }
  // Nothing whole to show: the row as it came, as Hermes's `decode_content` returns a row it can't read.
  return words.length > 0 ? words.join('\n\n') : text
}

function isTextPart(part: unknown): part is { type: 'text'; text: string } {
  return typeof part === 'object' && part !== null && (part as { type?: unknown }).type === 'text' && typeof (part as { text?: unknown }).text === 'string'
}
