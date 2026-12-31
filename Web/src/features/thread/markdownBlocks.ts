/**
 * A reply splits into Markdown and what isn't Markdown: `MEDIA:` lines (Hermes's line-level file
 * delivery), `::preview` widgets, and lines that are only a file's path. The Markdown between them
 * goes to Streamdown whole on the Mac, and to the iPhone's own renderer.
 */
import { parseArtifactDirective } from '@/model/artifacts/artifactDirective'
import { parseWidgetDirective, isWidgetPage, type WidgetDirective } from '@/model/chat/widgetDirective'

export type MessageBlock =
  | { kind: 'markdown'; text: string }
  /** A file on the gateway the Bot delivered. `voice`: the reply asked for its audio as a voice message. */
  | { kind: 'media'; path: string; voice: boolean }
  /** An HTML page the Bot wrote, run in the message (`::preview{file="…"}`). */
  | { kind: 'widget'; directive: WidgetDirective }
  /** An artifact's card (`::artifact{id="…"}`). It goes under the message, wherever the line was. */
  | { kind: 'artifact'; id: string }

export const voiceMarker = '[[audio_as_voice]]'

/** A line that only tells Hermes how to deliver files, which nobody reads. */
export function isDeliveryMarker(line: string): boolean {
  const trimmed = line.trim()
  return trimmed === voiceMarker || trimmed === '[[as_document]]'
}

/** The path in a `MEDIA:` line, unquoted; `null` when there is none. */
function mediaPath(value: string): string | null {
  let path = value.trim()
  const first = path[0]
  if (first && '`"\''.includes(first) && path.length > 1 && path.endsWith(first)) path = path.slice(1, -1)
  return path === '' ? null : path
}

/** A picture on the gateway a line's Markdown shows, and nothing else on it: `![Chart](/tmp/chart.png)`. */
function shownPicture(line: string): string | null {
  const path = /^!\[[^\]]*\]\((\/[^)\s]+)\)$/.exec(line)?.[1]
  if (!path) return null
  try {
    return decodeURI(path)
  } catch {
    return path
  }
}

// A chat's views render again on every change to it: parsing every message each time made long chats slow.
const parsed = new Map<string, MessageBlock[]>()
const keep = 500

/** `parse`, remembered for the most recent messages. */
export function messageBlocks(markdown: string): MessageBlock[] {
  const known = parsed.get(markdown)
  if (known) return known
  const blocks = parseBlocks(markdown)
  if (parsed.size >= keep) parsed.delete(parsed.keys().next().value!)
  parsed.set(markdown, blocks)
  return blocks
}

/** A message that only shows artifacts' cards, so there's nothing for a bubble to hold. */
export function isOnlyCards(markdown: string): boolean {
  const blocks = messageBlocks(markdown)
  return blocks.length > 0 && blocks.every(({ kind }) => kind === 'artifact')
}

export function parseBlocks(raw: string): MessageBlock[] {
  const markdown = raw.replace(/\r\n?/g, '\n')
  const blocks: MessageBlock[] = []
  let pending: string[] = []
  let inFence = false
  // Hermes's delivery markers (`[[audio_as_voice]]` from its TTS tool) aren't for reading; the
  // gateway strips them for its messaging platforms too.
  const voice = markdown.includes(voiceMarker)
  const flush = () => {
    const text = keepingLineBreaks(pending)
    if (text.trim() !== '') blocks.push({ kind: 'markdown', text })
    pending = []
  }
  for (const line of markdown.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) inFence = !inFence
    const widget = inFence ? null : parseWidgetDirective(trimmed)
    const artifact = inFence ? null : parseArtifactDirective(trimmed)
    const media = !inFence && trimmed.startsWith('MEDIA:') ? mediaPath(trimmed.slice('MEDIA:'.length)) : null
    const bare = inFence ? null : mediaPath(trimmed)
    if (!inFence && isDeliveryMarker(trimmed)) continue
    if (widget) {
      flush()
      // A file that isn't a page shows as the file, as in Hermes's desktop app.
      blocks.push(isWidgetPage(widget) ? { kind: 'widget', directive: widget } : { kind: 'media', path: widget.file, voice: false })
    } else if (artifact !== null) {
      flush()
      blocks.push({ kind: 'artifact', id: artifact })
    } else if (media) {
      flush()
      blocks.push({ kind: 'media', path: media, voice })
    } else if (!inFence && shownPicture(trimmed)) {
      flush()
      blocks.push({ kind: 'media', path: shownPicture(trimmed)!, voice: false })
    } else if (bare && sameList(filePaths(bare), [bare])) {
      // A line that's only the path to an image or a document: agents outside the desktop app name
      // the files they make that way.
      flush()
      blocks.push({ kind: 'media', path: bare, voice: false })
    } else {
      pending.push(line)
    }
  }
  flush()
  return blocks
}

const sameList = (lhs: string[], rhs: string[]) => lhs.length === rhs.length && lhs.every((value, index) => value === rhs[index])

const filePathPattern = /(?<![\w.~/:])\/(?!\/)[^\s`'"<>()[\]]+\.(?:png|jpe?g|gif|webp|bmp|heic|pdf|md|markdown)\b/gi

/** Absolute paths to images, PDFs and Markdown files in `text`, in order, each once: what the file viewer opens. */
export function filePaths(text: string): string[] {
  const seen = new Set<string>()
  for (const match of text.matchAll(filePathPattern)) seen.add(match[0])
  return [...seen]
}

/**
 * The paths named in a Markdown block's prose, to show under it: not in code, and not a link's address or an image's (those show themselves).
 */
export function namedFiles(markdown: string): string[] {
  const prose = markdown
    .replace(/(^|\n)(```|~~~)[\s\S]*?(\n\2[^\n]*|$)/g, '\n')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  return filePaths(prose)
}

/**
 * Turns each single line break in a reply into a hard break, so a line per item shows as one.
 * CommonMark joins such lines into one paragraph, but agents write them for platforms that show
 * them, and the gateway sends them as written. Blank lines still make paragraphs.
 *
 * Done with two trailing spaces, CommonMark's own hard break, which the parser ignores at the end
 * of a block: list items, headings, table rows and fences need no special case. Only code keeps its
 * lines as they are, since the spaces would be part of it.
 */
export function keepingLineBreaks(lines: readonly string[]): string {
  const result: string[] = []
  let fence: string | null = null
  let inIndentedCode = false
  const blank = (line: string) => line.trim() === ''
  lines.forEach((line, index) => {
    // A fence may sit in a quote or a list item.
    const trimmed = line.replace(/^[ >]+/, '')
    if (fence !== null) {
      if (trimmed.startsWith(fence.repeat(3))) fence = null
      result.push(line)
      return
    }
    const mark = trimmed[0]
    if ((mark === '`' || mark === '~') && trimmed.startsWith(mark.repeat(3))) {
      fence = mark
      result.push(line)
      return
    }
    const isBlank = blank(line)
    // Indented code can't interrupt a paragraph, so it starts after a blank line.
    const previousIsBlank = index === 0 || blank(lines[index - 1])
    if (!isBlank) inIndentedCode = isIndented(line) && (inIndentedCode || previousIsBlank)
    const breaks = !isBlank && !inIndentedCode && index + 1 < lines.length && !blank(lines[index + 1])
    if (!breaks) {
      result.push(line)
      return
    }
    const words = line.replace(/[ \t]+$/, '')
    // An odd run of backslashes is already a hard break.
    const slashes = /\\+$/.exec(words)?.[0].length ?? 0
    result.push(slashes % 2 === 1 ? line : words + '  ')
  })
  return result.join('\n')
}

/** Four columns in, a tab reaching the next multiple of four: deep enough for indented code. */
function isIndented(line: string): boolean {
  let column = 0
  for (const character of line) {
    if (character === ' ') column += 1
    else if (character === '\t') column += 4 - (column % 4)
    else break
    if (column >= 4) return true
  }
  return false
}

/** The audio files a reply's blocks deliver, for their voice memo transcripts. */
export function audioPaths(blocks: readonly MessageBlock[], isAudio: (path: string) => boolean): string[] {
  return blocks.flatMap((block) => (block.kind === 'media' && isAudio(block.path) ? [block.path] : []))
}
