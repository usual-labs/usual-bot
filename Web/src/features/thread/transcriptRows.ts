/**
 * Port of the row logic in UsualUI/Thread/TranscriptView.swift (`rows`, `joins`, `cardsIndex`,
 * `shown`, `spokenTexts`), Bubbles.swift's `WorkingRow.words`, TranscriptWindow.swift and
 * WidgetSuccession.swift: what a conversation shows, in order, without the views.
 */
import type { BotExchange } from '@/model/chat/botTalk'
import { parseHelperReport, parseProcessReport } from '@/model/chat/resultReports'
import { deliveredSpeech, speechTranscripts } from '@/model/chat/spokenAudio'
import type { ThreadState } from '@/model/chat/threadState'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { widgetOpening } from '@/model/chat/widgetDirective'
import { doing } from '@/features/thread/activitySummary'
import { audioPaths, messageBlocks } from '@/features/thread/markdownBlocks'
import { fileKind } from '@/features/files/fileKind'

/** A part of the transcript: an item, an exchange with another Bot folded into one line, what's live, or the cards waiting on you. */
export type Row =
  | { kind: 'item'; index: number; id: number }
  | { kind: 'exchange'; exchange: BotExchange; id: number }
  | { kind: 'live'; id: -1 }
  | { kind: 'cards'; id: -2 }
  /** What you wrote while the chat couldn't reach the gateway (`OutboxBubbles`): last, as it goes last. */
  | { kind: 'outbox'; id: -3 }

/** The items a row covers, `[start, end)`; `null` for live and cards. */
function rangeOf(row: Row): [number, number] | null {
  if (row.kind === 'item') return [row.index, row.index + 1]
  if (row.kind === 'exchange') return [row.exchange.start, row.exchange.end]
  return null
}

/** How Hermes starts a background process's notice (`format_process_notification`), for every outcome. The watch notices are about a process too. */
const processNoticeStarts = ['Background process ', 'Watch patterns disabled for process ', 'Watch-pattern overflow:', 'Watch-pattern notifications resumed.']

/** Also a notice in a shape `parseProcessReport` doesn't read: one stored as `internal_notification` keeps its brackets. */
function isProcessNotice(detail: string): boolean {
  const text = detail.startsWith('[IMPORTANT: ') ? detail.slice('[IMPORTANT: '.length) : detail.startsWith('[') ? detail.slice(1) : detail
  return processNoticeStarts.some((start) => text.startsWith(start))
}

/**
 * Port of ToolActivity.swift: what a Bot did on the way to a reply rather than said, which only the
 * Advanced view shows: tool steps, its to-do list and helpers, the approvals you answered, and
 * Hermes's notices about a background command or helpers. A command's notice holds the command and
 * its raw output, and the Bot's reply usually says what happened.
 */
export function isToolActivity(item: TranscriptItem): boolean {
  const content = item.content
  if (content.kind === 'activity' || content.kind === 'progress' || content.kind === 'approvals') return true
  if (content.kind === 'result') return isProcessNotice(content.detail) || parseHelperReport(content.detail) !== null
  return false
}

/**
 * Background commands that failed with no reply after them: the Simple view keeps each as one plain
 * line (`ResultLine`), as Hermes can end a notice's turn without the Bot saying anything. One whose
 * turn is still `running` waits, as its reply may be coming.
 */
export function unansweredFailures(items: readonly TranscriptItem[], running: boolean): ReadonlySet<number> {
  const kept = new Set<number>()
  items.forEach((item, index) => {
    if (item.content.kind !== 'result' || parseProcessReport(item.content.detail)?.outcome !== 'failed') return
    const next = items.slice(index + 1).find((later) => !isToolActivity(later))
    if (next ? next.content.kind !== 'assistant' : !running) kept.add(item.id)
  })
  return kept.size === 0 ? noneKept : kept
}

const noneKept: ReadonlySet<number> = new Set()

/** Whether a view leaves this out: tool activity in the Simple view, unless it's `kept` (`unansweredFailures`). */
export function isHidden(item: TranscriptItem, showingTools: boolean, kept: ReadonlySet<number> = noneKept): boolean {
  return !showingTools && isToolActivity(item) && !kept.has(item.id)
}

/**
 * The items from `start` in order with the cards at `split`, each of `exchanges` as one row. What's
 * live follows the newest message, so it sits above cards nothing has followed yet. The cards show
 * wherever they sit, after the whole of an exchange they came in. Without `showingTools`, tool
 * activity outside an exchange gets no row.
 */
export function transcriptRows(items: readonly TranscriptItem[], split: number, start = 0, exchanges: readonly BotExchange[] = [], showingTools = true, kept: ReadonlySet<number> = noneKept): Row[] {
  const rows: Row[] = []
  let index = 0
  while (index < items.length) {
    const exchange = exchanges.find((found) => found.start === index && found.end > found.start)
    if (exchange) {
      rows.push({ kind: 'exchange', exchange, id: items[index].id })
      index = exchange.end
    } else {
      if (!isHidden(items[index], showingTools, kept)) rows.push({ kind: 'item', index, id: items[index].id })
      index += 1
    }
  }
  const cut = rows.findIndex((row) => (rangeOf(row)?.[0] ?? 0) >= split)
  const live: Row = { kind: 'live', id: -1 }
  const cards: Row = { kind: 'cards', id: -2 }
  const all = cut < 0 ? [...rows, live, cards] : [...rows.slice(0, cut), cards, ...rows.slice(cut), live]
  return all.filter((row) => (rangeOf(row)?.[1] ?? Number.MAX_SAFE_INTEGER) > start)
}

/** Whether a reply joins the replies shown either side of it: a date between them parts them, and a hidden tool line doesn't. */
export function joins(items: readonly TranscriptItem[], index: number, dates: ReadonlyMap<number, string>, showingTools = true, kept: ReadonlySet<number> = noneKept): { above: boolean; below: boolean } {
  const isReply = (item: TranscriptItem | undefined) => item?.content.kind === 'assistant'
  if (!isReply(items[index])) return { above: false, below: false }
  const shown = (item: TranscriptItem) => !isHidden(item, showingTools, kept)
  const above = items.slice(0, index).findLast(shown)
  const below = items.slice(index + 1).find(shown)
  return {
    above: isReply(above) && !dates.has(items[index].id),
    below: below !== undefined && isReply(below) && !dates.has(below.id)
  }
}

/** Where the waiting cards sit: after the items there were when they appeared, so a message you send while one waits, and the answer, come after it like any other message. */
export function cardsIndex(items: readonly TranscriptItem[], anchor: number | null): number {
  if (anchor === null) return items.length
  // Undo can remove the anchor itself; an item from another device can land before it.
  const last = items.findLastIndex((item) => item.id <= anchor)
  return last + 1
}

/** The item as the chat shows it: a reply with its turn's voice files attached (`deliveredSpeech`). */
export function shownItem(items: readonly TranscriptItem[], index: number): TranscriptItem {
  const item = items[index]
  if (item.content.kind !== 'assistant') return item
  const text = deliveredSpeech(item.content.text, items, index)
  return text === item.content.text ? item : { ...item, content: { kind: 'assistant', text } }
}

/** The voice memo transcripts for a reply's audio, by path; empty for the rest. */
export function spokenTexts(shown: TranscriptItem, items: readonly TranscriptItem[], index: number): Record<string, string> {
  if (shown.content.kind !== 'assistant' || !shown.content.text.includes('MEDIA:')) return noTranscripts
  const audio = audioPaths(messageBlocks(shown.content.text), (path) => fileKind(path) === 'audio')
  return audio.length === 0 ? noTranscripts : speechTranscripts(items, index, audio)
}

/** One empty set for every message without voice memos, so a row that didn't change isn't built again. */
const noTranscripts: Record<string, string> = Object.freeze({}) as Record<string, string>

/** The words, and what screen readers say when that differs: they leave Hermes's faces out. */
export interface WorkingWords {
  text: string
  spoken?: string
  /** When the reply began (ms), for how long it has gone (`useReplyElapsed`); absent when unknown. */
  since?: number | null
}

export const typingWords = 'Typing…'

/**
 * What the turn is doing, for a chat that shows no reply being written: a wait or the Bot's
 * reasoning first, then the kind of tool running, then the face and verb Hermes picked for this
 * model call.
 */
export function workingWords(state: Pick<ThreadState, 'draft' | 'live' | 'items'> & { replyClock?: ThreadState['replyClock'] }): WorkingWords {
  const words = workingActivity(state)
  const since = state.replyClock?.began
  return since === undefined ? words : { ...words, since }
}

function workingActivity(state: Pick<ThreadState, 'draft' | 'live' | 'items'>): WorkingWords {
  if (state.draft !== '') return { text: typingWords }
  const said = state.live.status ?? state.live.thought
  if (said) return { text: said }
  const last = state.items[state.items.length - 1]
  if (last?.content.kind === 'activity') {
    const step = last.content.steps.findLast((item) => item.state === 'running')
    if (step) return { text: `${doing(step.name)}…` }
  }
  const mood = state.live.mood
  if (mood) {
    const verb = `${mood.verb}…`
    return { text: [mood.face, verb].filter(Boolean).join(' '), spoken: verb }
  }
  return { text: 'Thinking…' }
}

/**
 * The part of a long conversation that's built. A conversation shows its newest messages and adds
 * earlier ones as you scroll up to them, so a chat of a few hundred opens at once.
 */
export const windowFirst = 12
export const windowPage = 30

/** Where the shown items start. `firstId` is the earliest item shown (`null`: the newest page); `target` stays in view, such as one a search jumped to. */
export function windowStart(items: readonly TranscriptItem[], firstId: number | null, target: number | null = null): number {
  const newest = Math.max(items.length - windowFirst, 0)
  let start = newest
  if (firstId !== null) {
    // Undo can remove the first item shown; the one after it takes its place.
    const exact = items.findIndex((item) => item.id === firstId)
    const after = items.findIndex((item) => item.id > firstId)
    start = exact >= 0 ? exact : after >= 0 ? after : newest
  }
  if (target !== null) {
    const index = items.findIndex((item) => item.id === target)
    if (index >= 0) start = Math.min(start, index)
  }
  return start
}

/** The first item ID after adding `count` earlier items; `null` when there are none left to add. */
export function showingEarlier(items: readonly TranscriptItem[], firstId: number | null, count = windowPage, target: number | null = null): number | null {
  const start = windowStart(items, firstId, target)
  if (start <= 0) return null
  return items[Math.max(start - count, 0)].id
}

/** Back to the newest page, held there so messages arriving at the end don't push the top ones out from under the reader. */
export function newestPage(items: readonly TranscriptItem[]): number | null {
  return items.length === 0 ? null : items[Math.max(items.length - windowFirst, 0)].id
}

/**
 * The newest message showing each widget file. A Bot can write a new message's widget to a file
 * an earlier message already showed. The gateway keeps only the newest page, so the earlier widget
 * would turn into the new one: it stops reading its file once a later message shows it.
 */
export function widgetSuccession(items: readonly TranscriptItem[], authorOf: (item: TranscriptItem) => { author: string | null; text: string } | null = replyOf): Map<string, number> {
  const newest = new Map<string, number>()
  for (const item of items) {
    const reply = authorOf(item)
    // Most messages have none; this runs as the chat changes.
    if (!reply || !reply.text.includes(widgetOpening)) continue
    for (const block of messageBlocks(reply.text)) if (block.kind === 'widget') newest.set(successionKey(reply.author, block.directive.file), item.id)
  }
  return newest
}

export function successionKey(author: string | null, file: string): string {
  return `${author ?? ''}\u0000${file}`
}

function replyOf(item: TranscriptItem): { author: string | null; text: string } | null {
  switch (item.content.kind) {
    case 'assistant':
      return { author: null, text: item.content.text }
    case 'member':
      return { author: item.content.id, text: item.content.text }
    case 'background':
      return { author: null, text: item.content.result }
    default:
      return null
  }
}

/** Whether a later message shows `file` again. */
export function isReplaced(succession: ReadonlyMap<string, number>, file: string, item: number, author: string | null): boolean {
  const newest = succession.get(successionKey(author, file))
  return newest !== undefined && newest !== item
}
