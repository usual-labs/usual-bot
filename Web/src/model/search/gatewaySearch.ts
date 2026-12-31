/**
 * One match from the gateway's `GET /api/sessions/search`, and what the gateway found for the current
 * search as its answers arrive.
 */
import { field, rows, str } from '@/gateway/json'
import { isPagePromptPiece } from '@/model/artifacts/pagePrompt'
import { steerClose, steerOpen, steerPrefix } from '@/model/chat/gatewayTurn'
import { fold, type MessageHit, type MessageSearch, type TextRange } from '@/model/search/messageSearch'
import { Observable } from '@/model/observable'

/**
 * The best matching message of one conversation of one profile. Hermes returns no message ID or
 * time, only the conversation and a snippet with the matched words between `>>>` and `<<<`.
 */
export interface GatewaySearchResult {
  /** The conversation's live (compression tip) session ID. */
  sessionId: string
  /** The first session of the conversation, before any compression. */
  lineageRoot: string | null
  /** `user` or `assistant` for a message; `tool` for a tool's output, `null` for a title or ID match. */
  role: string | null
  snippet: string
}

/** A page of `GET /api/sessions/search`. */
export function parseSearchPage(value: unknown): GatewaySearchResult[] {
  return rows(field(value, 'results')).flatMap((row) => {
    const sessionId = str(field(row, 'session_id'))
    if (sessionId === undefined) return []
    return [{ sessionId, lineageRoot: str(field(row, 'lineage_root')) ?? null, role: str(field(row, 'role')) ?? null, snippet: str(field(row, 'snippet')) ?? '' }]
  })
}

/** Whether this is a message in the Bot's Bot Chat, the only chat the app shows. */
export function isInBotChat(result: GatewaySearchResult, chatId: string): boolean {
  return result.sessionId === chatId || result.lineageRoot === chatId
}

/** As a search result in the chat of `contactId`, or `null` for anything but your messages and the Bot's. */
export function gatewayHit(result: GatewaySearchResult, contactId: string, query: MessageSearch): MessageHit | null {
  const author = result.role === 'user' ? ({ kind: 'you' } as const) : result.role === 'assistant' ? ({ kind: 'agent' } as const) : null
  if (!author) return null
  // Only your messages are stored wrapped; a reply quoting the wrapper keeps it.
  const parsed = result.role === 'user' ? withoutSteerMarker(parseSnippet(result.snippet)) : parseSnippet(result.snippet)
  if (parsed.text === '') return null
  // What an artifact's page sent, or the plugin about one, is stored as yours too.
  if (result.role === 'user' && (isPagePromptPiece(parsed.text) || /<\/?usual-bot-artifact-changes/.test(parsed.text))) return null
  // Hermes's LIKE fallback marks nothing; show the query's words instead.
  const matches = parsed.matches.length ? parsed.matches : query.rangesIn(parsed.text)
  // The loaded message is searched without its links' addresses (`plainMessage`), whole or left open by the cut.
  const words = fold(parsed.text.replace(/\]\([^)\s]*\)?/g, ']'))
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 2)
  const shown = leadingUpTo(matches[0]?.start ?? null, parsed.text, matches)
  return { contactId, itemId: null, author, date: null, snippet: shown.text, matches: shown.matches, needle: words }
}

/**
 * Starts the snippet a few words before `match` when it's too far in for a narrow row to show, as
 * the browser's own snippets do.
 */
export function leadingUpTo(match: number | null, text: string, matches: TextRange[]): { text: string; matches: TextRange[] } {
  if (match === null || match <= 40) return { text, matches }
  let start = match - 24
  const space = text.slice(start, match).indexOf(' ')
  if (space >= 0) start += space + 1
  const shown = '…' + text.slice(start)
  const moved = matches.flatMap((range) => {
    const lower = range.start - start + 1
    return lower < 1 ? [] : [{ start: lower, end: range.end - start + 1 }]
  })
  return { text: shown, matches: moved }
}

/**
 * A message you sent while the Bot worked is stored wrapped for the model (`gatewayTurn.ts`), and the
 * snippet can hold some of the wrapping, cut anywhere in it. Only your words stay. The closing marker
 * is cut only where Hermes puts it: after the opening one, or ending the snippet.
 */
export function withoutSteerMarker(parsed: { text: string; matches: TextRange[] }): { text: string; matches: TextRange[] } {
  const { text } = parsed
  const cut = text.startsWith('…')
  const core = cut ? text.slice(1) : text
  let start = 0
  if (core.startsWith(steerPrefix)) {
    // The whole opening line, or another wording's up to its first `]`.
    const bracket = core.indexOf(']')
    start = (cut ? 1 : 0) + (core.startsWith(steerOpen) ? steerOpen.length : bracket < 0 ? core.length : bracket + 1)
  } else if (cut) {
    // Cut inside the opening line: what's left of it, word by word, ends the same.
    const words = steerOpen.split(' ')
    const tail = words.map((_, index) => words.slice(index).join(' ')).find((tail, index) => index > 0 && core.startsWith(tail))
    if (tail !== undefined) start = 1 + tail.length
  }
  let end = text.length
  const close = start > 0 ? text.indexOf(steerClose, start) : -1
  if (close >= 0) end = close
  else {
    const cutCloses = Array.from({ length: steerClose.length - 3 }, (_, index) => `${steerClose.slice(0, steerClose.length - 1 - index)}…`)
    const tail = [steerClose, `${steerClose}…`, ...cutCloses].find((tail) => text.endsWith(tail))
    if (tail !== undefined) end = text.length - tail.length
  }
  if ((start === 0 && end === text.length) || start > end) return parsed
  while (start < end && /\s/u.test(text[start])) start += 1
  while (start < end && /\s/u.test(text[end - 1])) end -= 1
  const matches = parsed.matches.flatMap((range) => (range.start >= start && range.end <= end ? [{ start: range.start - start, end: range.end - start }] : []))
  return { text: text.slice(start, end), matches }
}

/**
 * The snippet as one line of plain text, and where Hermes marked its matches. FTS5 marks matches
 * with `>>>` and `<<<` and cuts with `...`; the text is the message as stored, so Markdown marks
 * and line breaks are taken out.
 */
export function parseSnippet(raw: string): { text: string; matches: TextRange[] } {
  const pieces: Array<{ text: string; isMatch: boolean }> = []
  let rest = raw
  for (;;) {
    const open = rest.indexOf('>>>')
    if (open < 0) break
    pieces.push({ text: rest.slice(0, open), isMatch: false })
    rest = rest.slice(open + 3)
    const close = rest.indexOf('<<<')
    pieces.push({ text: close < 0 ? rest : rest.slice(0, close), isMatch: true })
    rest = close < 0 ? '' : rest.slice(close + 3)
  }
  pieces.push({ text: rest, isMatch: false })

  let text = ''
  const marked: TextRange[] = []
  for (const piece of pieces) {
    let clean = piece.text
    for (const mark of ['**', '__', '~~', '`']) clean = clean.split(mark).join('')
    clean = clean.replace(/\s+/gu, ' ')
    if (clean.startsWith(' ') && (text === '' || text.endsWith(' '))) clean = clean.slice(1)
    const core = clean.trim()
    if (piece.isMatch && core !== '') {
      const start = text.length + (clean.startsWith(' ') ? 1 : 0)
      marked.push({ start, end: start + core.length })
    }
    text += clean
  }
  text = text.replace(/ +$/u, '')
  let dropped = 0
  if (text.startsWith('...')) {
    text = '…' + text.slice(3)
    dropped = 2
  }
  if (text.endsWith('...')) text = text.slice(0, -3) + '…'
  const matches = marked.flatMap((mark) => {
    const start = mark.start - dropped
    const end = mark.end - dropped
    return start >= 0 && end <= text.length && start < end ? [{ start, end }] : []
  })
  return { text, matches }
}

/** Answers a search for one profile, instead of the gateway in the demo and tests. */
export type SearchFetch = (profile: string, query: string) => Promise<GatewaySearchResult[]>

/** What the gateway found for the current search, chat by chat, as its answers arrive. */
export class GatewaySearch extends Observable {
  /** Each profile's search returns at most this many conversations; the Bot Chat is one of them. 100 is the gateway's own cap (`search_sessions`'s `safe_limit`). */
  static readonly resultLimit = 100
  /** Profiles asked at once. */
  static readonly concurrency = 4

  /** The query the answers are for, trimmed. */
  query: string | null = null
  /** The best match in each Bot's Bot Chat that the gateway reported. */
  hits = new Map<string, MessageHit>()
  /** Bots whose answer hasn't come yet. */
  waiting = new Set<string>()
  /** The gateway has no search endpoint; asked once per sign-in. */
  isUnsupported = false
  /** How long typing must pause before the gateway is asked. Tests set zero. */
  delayMs = 350
  /** Answers instead of the gateway: the demo and tests. */
  fetch: SearchFetch | null = null
  /** @internal Moves on every new search, so answers to an old one are dropped. */
  generation = 0
  /** @internal The pause in typing. */
  timer: ReturnType<typeof setTimeout> | null = null

  start(query: string, waitingOn: Set<string>) {
    this.query = query
    this.hits = new Map()
    this.waiting = waitingOn
    this.changed()
  }

  receive(hit: MessageHit | null, contactId: string, query: string) {
    if (query !== this.query) return
    this.waiting.delete(contactId)
    if (hit) this.hits.set(contactId, hit)
    this.changed()
  }

  clear() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.generation += 1
    if (this.query === null && this.hits.size === 0 && this.waiting.size === 0) return
    this.query = null
    this.hits = new Map()
    this.waiting = new Set()
    this.changed()
  }

  reset() {
    this.clear()
    this.isUnsupported = false
  }
}
