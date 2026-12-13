/**
 * Port of HermesKit/Chat/SpokenAudio.swift (data only: no playback here).
 *
 * Voice replies: audio a speech tool made, and the text it was asked to say.
 */
import { field, nonBlank, rows, str } from '@/gateway/json'
import type { ToolStep, TranscriptItem } from '@/model/chat/transcriptItem'

/**
 * Hermes's own, and Fish Audio's plugin (`fishaudio/fish-audio-hermes`), which speaks with its own
 * tool, names the file itself and leaves out `[[audio_as_voice]]` on surfaces it counts as local.
 * TTS plugins that are providers for `text_to_speech` need nothing here.
 */
export const speechToolNames: ReadonlySet<string> = new Set(['text_to_speech', 'fish_speak'])

/** Reads a speech call's text and files from its `args` and `result`. */
export function readSpeech(step: ToolStep, args: unknown, result?: unknown): void {
  if (!speechToolNames.has(step.name)) return
  const text = nonBlank(str(field(args, 'text')))
  if (text !== undefined) step.spokenText = text
  const paths = field(result, 'file_paths')
  if (Array.isArray(paths)) {
    step.audioFiles = rows(paths).map(str).filter((path): path is string => path !== undefined)
    return
  }
  const path = str(field(result, 'file_path')) ?? str(field(args, 'output_path'))
  if (path !== undefined) step.audioFiles = [path]
}

/**
 * Transcripts for the audio files a reply delivers, by path: what the speech calls in its
 * turn said. Live, a call names its files. History keeps only the call's arguments, so there calls
 * pair with the reply's audio in order, and only when the counts match: a transcript is never guessed.
 */
export function speechTranscripts(items: readonly TranscriptItem[], index: number, audioPaths: string[]): Record<string, string> {
  if (audioPaths.length === 0 || index < 0 || index >= items.length) return {}
  const calls: ToolStep[] = []
  for (let at = index - 1; at >= 0; at--) {
    const content = items[at].content
    if (content.kind === 'user') break
    if (content.kind === 'activity') calls.unshift(...content.steps.filter((step) => speechToolNames.has(step.name) && step.spokenText !== undefined))
  }
  const transcripts: Record<string, string> = {}
  let paths = [...audioPaths]
  const unnamed: ToolStep[] = []
  for (const call of calls) {
    const files = call.audioFiles ?? []
    const path = files.find((file) => paths.includes(file))
    if (path !== undefined) {
      transcripts[path] = call.spokenText!
      paths = paths.filter((item) => !files.includes(item))
    } else {
      unnamed.push(call)
    }
  }
  if (unnamed.length === paths.length) unnamed.forEach((call, at) => (transcripts[paths[at]] = call.spokenText!))
  return transcripts
}

/**
 * A reply's text with its turn's speech files as `MEDIA:` lines, so they play. A bare path with the
 * tool's default file name becomes a `MEDIA:` line, and the last reply of a turn gets any file the
 * turn's calls made that it doesn't name. History keeps only the calls' arguments, so there only the
 * bare paths can be found.
 */
export function deliveredSpeech(text: string, items: readonly TranscriptItem[], index: number): string {
  const last = isLastReplyOfTurn(items, index)
  if (!text.includes('tts_') && !text.includes('fish-') && (!last || turnFiles(items, index).length === 0)) return text
  const lines: string[] = []
  const named = new Set<string>()
  let inFence = false
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) inFence = !inFence
    if (inFence || trimmed.startsWith('MEDIA:')) {
      if (!inFence && trimmed.startsWith('MEDIA:')) named.add(mediaPath(trimmed))
      lines.push(line)
      continue
    }
    const paths = speechPaths(line)
    if (paths.length === 0) {
      lines.push(line)
      continue
    }
    const rest = withoutSpeechPaths(line, paths)
    if (rest !== null) lines.push(rest)
    for (const path of paths) {
      if (named.has(path)) continue
      lines.push(`MEDIA:${path}`)
      named.add(path)
    }
  }
  if (last) {
    for (const path of turnFiles(items, index)) {
      if (named.has(path)) continue
      lines.push(`MEDIA:${path}`)
      named.add(path)
    }
  }
  return lines.join('\n')
}

/** `line` without the speech files it names; `null` when nothing worth reading is left, such as "Voice memo saved to:". */
export function withoutSpeechPaths(line: string, given?: string[]): string | null {
  const paths = given ?? speechPaths(line)
  if (paths.length === 0) return line
  let rest = line
  for (const path of paths) {
    rest = rest.split(`\`${path}\``).join('')
    rest = rest.split(path).join('')
  }
  while (rest.includes('  ')) rest = rest.replaceAll('  ', ' ')
  rest = rest.trim()
  const label = rest.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, '')
  const introducesThePath = rest.endsWith(':') && label.length <= 60
  return label === '' || introducesThePath ? null : rest
}

/** Absolute paths in `line` whose file name is the TTS tool's default. */
export function speechPaths(line: string): string[] {
  return line
    .split(/[\s`"'()<>[\]]+/)
    .map((token) => token.replace(/[.,;:!?]+$/, ''))
    .filter((path) => (path.startsWith('/') || path.startsWith('~/')) && isSpeechFile(path))
}

/**
 * Whether `path` has the name a speech tool gives the files it writes by default: Hermes's
 * `tts_<date>_<time>_<microseconds>.<ext>` (`_resolve_output_base` in `tools/tts_tool.py`), or Fish
 * Audio's `fish-<12 hex>.<ext>` (`_speak` in `fish_audio/tools.py`).
 */
export function isSpeechFile(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1)
  return /^(tts_\d{8}_\d{6}(_\d+)?|fish-[0-9a-f]{12})\.[A-Za-z0-9]+$/.test(name)
}

function mediaPath(line: string): string {
  return line.slice('MEDIA:'.length).replace(/^[\s`"']+|[\s`"']+$/g, '')
}

function isLastReplyOfTurn(items: readonly TranscriptItem[], index: number): boolean {
  if (index < 0 || index >= items.length) return false
  for (const item of items.slice(index + 1)) {
    if (item.content.kind === 'user') return true
    if (item.content.kind === 'assistant') return false
  }
  return true
}

/** The files the turn's `text_to_speech` calls made, in order. */
function turnFiles(items: readonly TranscriptItem[], index: number): string[] {
  const files: string[] = []
  for (let at = Math.min(index, items.length) - 1; at >= 0; at--) {
    const content = items[at].content
    if (content.kind === 'user') return files
    if (content.kind === 'activity') files.unshift(...content.steps.filter((step) => speechToolNames.has(step.name)).flatMap((step) => step.audioFiles ?? []))
  }
  return files
}
