/**
 * Port of HermesKit/Chat/Silence.swift.
 *
 * A Bot's word for "nothing to say": a reply that is only `[SILENT]` or `NO_REPLY`. Hermes asks for
 * one when a routine finds nothing new, another Bot sends a note, or a background process ends, and
 * keeps it in the history as the model wrote it. Its own chats drop it before you see it
 * (`gateway/response_filters.py`); the app's chats get it as text, so the app drops it too.
 */

/** `LIVE_GATEWAY_SILENT_MARKERS`, with the Chinese forms a model may translate them into. */
const markers = new Set(['[SILENT]', 'SILENT', 'NO_REPLY', 'NO REPLY', '[静默]', '静默', '[沉默]', '沉默'])
/** Longer than any marker could be, even with stray punctuation. */
const lengthCap = 64

/** Whether `text` is only a marker: the Bot chose not to reply. Prose that mentions one is a reply. */
export function isSilenceMarker(text: string): boolean {
  return candidates(text).some((candidate) => markers.has(candidate))
}

/** `text` without a marker on its own last line: "Done.\n\nNO_REPLY" is "Done.". */
export function withoutClosingMarker(text: string): string {
  const { head, tail } = lastLine(text)
  return head !== '' && isSilenceMarker(tail) ? head : text
}

/**
 * What of a reply still streaming can show: nothing while it could still become a marker
 * ("NO_RE"), and not a last line that could still become a closing one.
 */
export function shownWhileStreaming(text: string): string {
  if (isSilenceMarker(text) || isPartialMarker(text)) return ''
  const { head, tail } = lastLine(text)
  return head !== '' && (isSilenceMarker(tail) || isPartialMarker(tail)) ? head : text
}

function isPartialMarker(text: string): boolean {
  const stripped = text.trim()
  if (stripped === '' || [...stripped].length > lengthCap) return false
  const forms = candidates(text)
  return [...markers].some((marker) => forms.some((form) => marker.startsWith(form)))
}

function candidates(text: string): string[] {
  const stripped = text.trim()
  if (stripped === '' || [...stripped].length > lengthCap) return []
  // Stray punctuation round it (".NO_REPLY", "*NO_REPLY*"), but brackets stay: "[SILENT" isn't one.
  const bare = stripped.replace(/^[^\P{P}[\]]+|[^\P{P}[\]]+$/gu, '').trim()
  return [...new Set([stripped, bare])].filter((form) => form !== '').map(canonical)
}

function canonical(text: string): string {
  return text.toUpperCase().split(/\s+/).filter(Boolean).join(' ')
}

function lastLine(text: string): { head: string; tail: string } {
  const trimmed = text.replace(/\s+$/u, '')
  const newline = trimmed.lastIndexOf('\n')
  if (newline < 0) return { head: '', tail: trimmed }
  return { head: trimmed.slice(0, newline).replace(/\s+$/u, ''), tail: trimmed.slice(newline + 1) }
}
