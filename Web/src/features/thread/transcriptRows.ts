/** What a conversation shows, in order, without the views. */
import type { ArtifactIcon } from '@/model/artifacts/artifact'
import { artifactWords } from '@/model/artifacts/words'
import type { BotExchange } from '@/model/chat/botTalk'
import type { MadeArtifact } from '@/model/chat/madeArtifacts'
import { replyWords } from '@/model/chat/nameLine'
import { parseHelperReport, parseProcessReport } from '@/model/chat/resultReports'
import { deliveredSpeech, speechTranscripts } from '@/model/chat/spokenAudio'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { widgetOpening } from '@/model/chat/widgetDirective'
import { audioPaths, messageBlocks } from '@/features/thread/markdownBlocks'
import { fileKind } from '@/features/files/fileKind'
import type { BotMachine } from '@/model/screen/setUpAsk'

/** A part of the transcript: an item, an exchange with another Bot folded into one line, what's live, or the cards waiting on you. */
export type Row =
  | { kind: 'item'; index: number; id: number }
  | { kind: 'exchange'; exchange: BotExchange; id: number }
  | { kind: 'live'; id: -1 }
  | { kind: 'cards'; id: -2 }
  /** What you wrote while the chat couldn't reach the gateway (`OutboxBubbles`): last, as it goes last. */
  | { kind: 'outbox'; id: -3 }
  /** What the Bot is doing, after everything else, unless Settings › Labs has it elsewhere. */
  | { kind: 'status'; id: -4 }
  /** The Bot's computer or browser, after what's been said, when Settings › Labs shows it. */
  | { kind: 'screen'; id: -5; machine: BotMachine }
  /** What sits above the message box otherwise, when Settings › Labs keeps that clear: a goal that ended, side questions, a Stop that failed (`EndNotes`). */
  | { kind: 'notes'; id: -6 }
  /** And what waits to go, after everything else (`QueuedBubbles`). */
  | { kind: 'queue'; id: -7 }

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
 * What a Bot did on the way to a reply rather than said, which the chat leaves out: tool steps, its
 * to-do list and helpers, the approvals you answered, and Hermes's notices about a background command
 * or helpers. A command's notice holds the command and its raw output, and the Bot's reply usually says
 * what happened. The line under a long reply opens onto its steps (`stepGroups`).
 */
export function isToolActivity(item: TranscriptItem): boolean {
  const content = item.content
  if (content.kind === 'activity' || content.kind === 'progress' || content.kind === 'approvals') return true
  if (content.kind === 'result') return isProcessNotice(content.detail) || parseHelperReport(content.detail) !== null
  return false
}

/**
 * Background commands that failed with no reply after them: the chat keeps each as one plain
 * line, as Hermes can end a notice's turn without the Bot saying anything. One whose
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

/** Whether this gets no row of its own: tool activity, unless it's `kept` (`unansweredFailures`), and an artifact's card, which is part of the row before it (`cardsByRow`). */
export function isHidden(item: TranscriptItem, kept: ReadonlySet<number> = noneKept): boolean {
  return item.content.kind === 'artifact' || (isToolActivity(item) && !kept.has(item.id))
}

/** Which items start a row; an exchange with another Bot has one, at its first. */
export const startsRow = (items: readonly TranscriptItem[], exchanges: readonly BotExchange[], kept: ReadonlySet<number>) => (index: number): boolean => {
  const inside = exchanges.find(({ start, end }) => start <= index && index < end)
  return inside ? inside.start === index : !isHidden(items[index], kept)
}

/** An artifact's card. `id` is `null` for one that's still being written and has no name yet. */
export interface ShownCard {
  id: string | null
  name: string
  icon: ArtifactIcon
  isBusy: boolean
}

/**
 * The cards of the artifacts each turn made, by the ID of the row they're part of: the message before them, or the
 * exchange with another Bot they came in. `live`: the ones the running turn is making, which go under what it said
 * already. With nothing said yet they're under `null`, for the row of what's live.
 */
export function cardsByRow(items: readonly TranscriptItem[], exchanges: readonly BotExchange[], kept: ReadonlySet<number>, live: readonly ShownCard[] = [], turnStart = items.length): ReadonlyMap<number | null, readonly ShownCard[]> {
  if (live.length === 0 && !items.some(({ content }) => content.kind === 'artifact')) return noCards
  const cards = new Map<number | null, readonly ShownCard[]>()
  let row: number | null = null
  let isReply = false
  items.forEach((item, index) => {
    const { content } = item
    const exchange = exchanges.find(({ start, end }) => start <= index && index < end)
    if (content.kind === 'artifact') {
      const at = exchange ? items[exchange.start].id : row
      if (at !== null) cards.set(at, [...(cards.get(at) ?? []), { id: content.id, name: content.name, icon: content.icon, isBusy: false }])
    } else if (!isHidden(item, kept)) {
      row = item.id
      isReply = content.kind === 'assistant' && !exchange && index >= turnStart
    }
  })
  if (live.length > 0) cards.set(isReply ? row : null, live)
  return cards
}

const noCards: ReadonlyMap<number | null, readonly ShownCard[]> = new Map()

const unnamed: readonly ShownCard[] = [{ id: null, name: artifactWords.newOne, icon: 'page', isBusy: true }]

/** What the running turn is making, as cards. `isWriting`: one that has no name yet has taken a moment. */
export const liveCards = (made: readonly MadeArtifact[], isWriting: boolean): readonly ShownCard[] => (made.length === 0 && isWriting ? unnamed : made)

/**
 * The items from `start` in order with the cards at `split`, each of `exchanges` as one row. What's
 * live follows the newest message, so it sits above cards nothing has followed yet. The cards show
 * wherever they sit, after the whole of an exchange they came in. Tool
 * activity outside an exchange gets no row, unless it's `kept`. `until` ends them short of the newest (a jump far up,
 * `TranscriptWindow`), without what goes with the newest: what's live and the cards.
 */
export function transcriptRows(items: readonly TranscriptItem[], split: number, start = 0, exchanges: readonly BotExchange[] = [], kept: ReadonlySet<number> = noneKept, until: number | null = null): Row[] {
  const rows: Row[] = []
  let index = 0
  while (index < (until ?? items.length)) {
    const exchange = exchanges.find((found) => found.start === index && found.end > found.start)
    if (exchange) {
      rows.push({ kind: 'exchange', exchange, id: items[index].id })
      index = exchange.end
    } else {
      if (!isHidden(items[index], kept)) rows.push({ kind: 'item', index, id: items[index].id })
      index += 1
    }
  }
  if (until !== null) return rows.filter((row) => (rangeOf(row)?.[1] ?? 0) > start)
  const cut = rows.findIndex((row) => (rangeOf(row)?.[0] ?? 0) >= split)
  const live: Row = { kind: 'live', id: -1 }
  const cards: Row = { kind: 'cards', id: -2 }
  const all = cut < 0 ? [...rows, live, cards] : [...rows.slice(0, cut), cards, ...rows.slice(cut), live]
  return all.filter((row) => (rangeOf(row)?.[1] ?? Number.MAX_SAFE_INTEGER) > start)
}

/** Whether a reply joins the replies shown either side of it: a date between them parts them, and a hidden tool line doesn't. */
export function joins(items: readonly TranscriptItem[], index: number, dates: ReadonlyMap<number, string>, kept: ReadonlySet<number> = noneKept): { above: boolean; below: boolean } {
  const isReply = (item: TranscriptItem | undefined) => item?.content.kind === 'assistant'
  if (!isReply(items[index])) return { above: false, below: false }
  // A card between them parts them too.
  const shown = (item: TranscriptItem) => item.content.kind === 'artifact' || !isHidden(item, kept)
  const above = items.slice(0, index).findLast(shown)
  const below = items.slice(index + 1).find(shown)
  return {
    above: isReply(above) && !dates.has(items[index].id),
    below: below !== undefined && isReply(below) && !dates.has(below.id)
  }
}

/**
 * Whether the reply at `index` came because a background task or helpers finished, not because someone
 * wrote. What started a turn comes before everything the turn did.
 */
export function startedByWork(items: readonly TranscriptItem[], index: number): boolean {
  for (let at = index - 1; at >= 0; at -= 1) {
    const { kind } = items[at].content
    if (kind === 'result') return isToolActivity(items[at])
    if (!turnKinds.has(kind)) return false
  }
  return false
}

/** What a turn adds itself. */
const turnKinds: ReadonlySet<TranscriptItem['content']['kind']> = new Set(['assistant', 'activity', 'progress', 'approvals', 'botAsk', 'notice', 'viewNotice', 'artifact'])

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

/** The words, and what screen readers say when that differs. */
export interface WorkingWords {
  text: string
  spoken?: string
  /** When the reply began (ms), for how long it has gone (`useReplyElapsed`); absent when unknown. */
  since?: number | null
}

/** What a running reply shows: "Typing" or "Working" (`replyWords`). */
export function workingWords(state: Parameters<typeof replyWords>[0]): WorkingWords {
  return replyWords(state)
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
