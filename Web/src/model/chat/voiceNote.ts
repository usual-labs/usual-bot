/**
 * A voice note you send: a recording that goes as a file, named so the app can show it again as
 * one, with what the Bot's speech-to-text heard written in the message. Hermes's Webapp doesn't
 * transcribe an audio file itself (an `@file:` to one reaches the model as "binary file, use your
 * tools"), so the words go in the text for the Bot to read, as Hermes does for voice messages on
 * Telegram and the other platforms.
 */

/**
 * The note's file name for what was recorded: AAC in MP4 (`Voice note.m4a`) where the page can, else Ogg
 * or WebM with Opus. WebM goes as `.weba`, which says audio where `.webm` would say video. The gateway keeps an upload's name,
 * adding `-2` and so on when the chat has one already.
 */
export function voiceNoteFileName(type: string): string {
  if (type.includes('mp4') || type.includes('aac')) return 'Voice note.m4a'
  if (type.includes('ogg')) return 'Voice note.ogg'
  return 'Voice note.weba'
}

const noteExtensions = new Set(['m4a', 'ogg', 'weba'])

/** Whether a path names a voice note sent from this app. The Mac knows only its own `.m4a`. */
export function isVoiceNote(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return name.startsWith('Voice note') && dot > 0 && noteExtensions.has(name.slice(dot + 1).toLowerCase())
}

/** Starts the line that carries the transcript. Not translated: it's what the Bot reads, and what the app looks for in the history. */
const transcriptPrefix = 'Voice note transcript: '

/** `text` with the transcript as its last line, when there is one. */
export function voiceNoteMessage(text: string, transcript: string | null): string {
  const words = (transcript ?? '')
    .split(/\r\n|\r|\n/)
    .join(' ')
    .trim()
  if (words === '') return text
  const line = `${transcriptPrefix}“${words}”`
  const trimmed = text.trim()
  return trimmed === '' ? line : `${trimmed}\n\n${line}`
}

/** As `splitVoiceNote`, where a message's files come beside its text: a room's. */
export function splitNoteBeside(text: string, fileNames: readonly string[]): { text: string; transcript: string | null } {
  return fileNames.some(isVoiceNote) ? splitVoiceNote(text) : { text, transcript: null }
}

/** Takes the transcript line off the end of a message's text (its attachments already split off): what you wrote, and what your voice note said. */
export function splitVoiceNote(text: string): { text: string; transcript: string | null } {
  const lines = text.split('\n')
  const last = lines[lines.length - 1]
  if (last === undefined || !last.startsWith(transcriptPrefix)) return { text, transcript: null }
  lines.pop()
  let words = last.slice(transcriptPrefix.length).trim()
  if (words.length >= 2 && words.startsWith('“') && words.endsWith('”')) words = words.slice(1, -1)
  return { text: lines.join('\n').trim(), transcript: words === '' ? null : words }
}
