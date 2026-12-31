/**
 * What a chat or a room shows, in order, worked out by the web's own rules (`transcriptRows.ts`).
 * What's said is worked out once and kept (`chatSaid`): a reply on its way changes the end of the
 * list often, and a long chat's hundreds of messages with it would be work for nothing.
 */
import type { MemberColor } from '@/features/rooms/memberColor'
import { dateLabels } from '@/features/thread/dateLabels'
import { outboxWords } from '@/features/thread/outboxWords'
import { cardsByRow, cardsIndex, isHidden, isToolActivity, shownItem, type ShownCard, spokenTexts, startedByWork, startsRow, transcriptRows, unansweredFailures, type WorkingWords } from '@/features/thread/transcriptRows'
import type { ChatEnd } from '@/features/thread/useChatEnd'
import type { Artifact } from '@/model/artifacts/artifact'
import { type RunLine, runLines } from '@/model/artifacts/shown'
import { allExchanges, type BotExchange } from '@/model/chat/botTalk'
import type { ChatStatus } from '@/model/chat/chatStatus'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import { newLineItem, type ReadableItem } from '@/model/chat/readState'
import { isWorthALine, type ReplyTime } from '@/model/chat/replyTime'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { TurnFailure } from '@/model/chat/turnFailure'
import type { Contact } from '@/model/contact'
import type { PendingRoomMessage } from '@/model/rooms/roomContext'
import type { RoomFile } from '@/model/rooms/roomMessages'
import type { RoomThread } from '@/model/rooms/RoomThread'
import type { BotMachine } from '@/model/screen/setUpAsk'
import type { Going } from './going'

/** Who wrote a room member's message. A member who left keeps its name. */
export interface Author {
  id: string
  name: string
  contact: Contact
  /** How a message addresses it. */
  handle: string | null
  color: MemberColor
  /** Whose files its words name. */
  profile: string | null
}

/** What's drawn with a message: the cards of the artifacts its turn made, and what routines did to the Bot's artifacts before the next one. */
interface With {
  cards: readonly ShownCard[]
  runs: readonly RunLine[]
}

export interface ItemRow extends With {
  kind: 'item'
  key: string
  item: TranscriptItem
  date: string | undefined
  joinsAbove: boolean
  joinsBelow: boolean
  /** Rooms: who said it, and what of someone's it answers. */
  author: Author | null
  answers: { itemId: number; author: string; color: MemberColor | null; text: string } | null
  files: readonly RoomFile[]
  /** How long the reply took, if it's worth a line. */
  time: ReplyTime | null
  /** Background work started that reply, not someone's message. */
  afterWork: boolean
  /** Its audio files' words, by path. */
  spoken: Record<string, string>
}

/** One line of a conversation's list. */
export type ChatRow =
  | ItemRow
  /** Another Bot's message and everything done for it, in one line. */
  | ({ kind: 'exchange'; key: string; exchange: BotExchange; items: readonly TranscriptItem[]; date: string | undefined; isRunning: boolean } & With)
  /** The NEW line, over the first message you hadn't read, with that one's date. A row of its own: the list opens with it in the middle. */
  | { kind: 'new'; key: string; date: string | undefined }
  /** Yours, not with the gateway yet: what you send goes behind these, so they have to show. */
  | { kind: 'unsent'; key: string; message: QueuedMessage; failed: boolean; words: string }
  /** The artifacts the running turn is making, before it has said anything. */
  | { kind: 'making'; key: 'making'; cards: readonly ShownCard[] }
  /** What waits on you. */
  | { kind: 'cards'; key: 'cards' }
  /** The last reply didn't finish: what happened, where its notice would be. */
  | { kind: 'failure'; key: string; failure: TurnFailure; date: string | undefined }
  /** Shared from another app, and not with the gateway yet. */
  | { kind: 'going'; key: string; going: Going }
  /** What the Bot is doing, after everything else, unless Settings › Labs has it elsewhere. */
  | { kind: 'status'; key: 'status'; status: ChatStatus }
  /** The Bot's computer or browser, after what's been said, when Settings › Labs shows it. */
  | { kind: 'screen'; key: 'screen'; machine: BotMachine }
  /** What sits over the message box otherwise, when Settings › Labs keeps that clear (`EndNotes`), and what waits to go, after everything else (`QueuedBubbles`). */
  | { kind: 'notes'; key: 'notes' }
  | { kind: 'queue'; key: 'queue' }
  /** Rooms: yours, until the room has it. */
  | { kind: 'sending'; key: string; message: PendingRoomMessage }
  /** Rooms: a member at work, or `null` for "someone". */
  | { kind: 'replying'; key: string; author: Author | null; words: WorkingWords }

interface Said {
  items: readonly TranscriptItem[]
  /** Another copy of the chat numbers its items afresh. */
  load: number
  newLine: number | null
}

/** Each item's place among the ones shown: whether a reply joins the replies either side of it. `joins` of the web, for all of them in one go. */
function joining(items: readonly TranscriptItem[], dates: ReadonlyMap<number, string>, kept: ReadonlySet<number>): Map<number, { above: boolean; below: boolean }> {
  const found = new Map<number, { above: boolean; below: boolean }>()
  let before: TranscriptItem | null = null
  for (const item of items) {
    // A card between two of them parts them.
    if (item.content.kind !== 'artifact' && isHidden(item, kept)) continue
    if (item.content.kind === 'assistant') {
      const above = before?.content.kind === 'assistant' && !dates.has(item.id)
      if (above) found.get(before!.id)!.below = true
      found.set(item.id, { above, below: false })
    }
    before = item
  }
  return found
}

const apart = { above: false, below: false }

export interface ChatSaid extends Said {
  /** How many of the items were there when what waits on you appeared; the cards come after them. */
  cardsAt: number
  failure: TurnFailure | null
  times: Record<number, ReplyTime>
  isRunning: boolean
  /** The turn running is one for another Bot. */
  isForABot: boolean
  /** The artifacts the running turn is making (`liveCards`), and which item it starts at. */
  making?: readonly ShownCard[]
  turnStart?: number
  /** The Bot's, for what its routines did to them. */
  artifacts?: readonly Artifact[]
}

/** A Bot's chat: what's been said, with a place for its cards. */
export function chatSaid({ items, load, newLine, cardsAt, failure, times, isRunning, isForABot, making = none, turnStart, artifacts = none }: ChatSaid): ChatRow[] {
  const kept = unansweredFailures(items, isRunning)
  const dates = dateLabels(items.filter((item) => !isHidden(item, kept)))
  const joined = joining(items, dates, kept)
  const exchanges = allExchanges(items)
  const isStart = startsRow(items, exchanges, kept)
  const cards = cardsByRow(items, exchanges, kept, making, turnStart)
  const runs = runLines(items, artifacts, (_, index) => isStart(index))
  const beside = (id: number, index: number): With => ({ cards: cards.get(id) ?? none, runs: runs.get(index) ?? none })
  return transcriptRows(items, cardsAt, 0, exchanges, kept).flatMap((row): ChatRow[] => {
    if (row.kind === 'cards') return [{ kind: 'cards', key: 'cards' }]
    if (row.kind === 'live') return cards.has(null) ? [{ kind: 'making', key: 'making', cards: cards.get(null)! }] : []
    if (row.kind === 'exchange') {
      const inside = items.slice(row.exchange.start, row.exchange.end)
      return withLine(inside.some((item) => item.id === newLine), { kind: 'exchange', key: `${load}:${row.id}`, exchange: row.exchange, items: inside, date: dates.get(row.id), isRunning: isForABot && row.exchange.end === items.length, ...beside(row.id, row.exchange.start) })
    }
    if (row.kind !== 'item') return []
    const date = dates.get(row.id)
    if (failure?.noticeId === row.id) return [{ kind: 'failure', key: `failure:${row.id}`, failure, date }]
    const item = shownItem(items, row.index)
    const { above, below } = joined.get(row.id) ?? apart
    const time = times[row.id]
    const showsTime = time !== undefined && isWorthALine(time)
    return withLine(row.id === newLine, { kind: 'item', key: `${load}:${row.id}`, item, date, joinsAbove: above, joinsBelow: below, author: null, answers: null, files: none, time: showsTime ? time : null, afterWork: showsTime && startedByWork(items, row.index), spoken: spokenTexts(item, items, row.index), ...beside(row.id, row.index) })
  })
}

const none: readonly never[] = []

/** The row, after the NEW line when that goes over it. */
function withLine(isNew: boolean, row: Extract<ChatRow, { kind: 'item' | 'exchange' }>): ChatRow[] {
  return isNew ? [{ kind: 'new', key: `new:${row.key}`, date: row.date }, { ...row, date: undefined }] : [row]
}

/** A Bot's chat with yours that wait after it. `status` is what the Bot is doing, at its end; none at rest. The cards are among what's said. */
export function chatRows(thread: ChatThread, said: readonly ChatRow[], going: readonly Going[] = [], status: ChatStatus | null = null, screen: BotMachine | null = null, end: Pick<ChatEnd, 'hasNotes' | 'hasQueue'> | null = null): ChatRow[] {
  const rows: ChatRow[] = said.filter((row) => row.kind !== 'cards' || thread.needsYou)
  if (screen) rows.push({ kind: 'screen', key: 'screen', machine: screen })
  for (const message of thread.outbox) {
    const sending = thread.outboxStatus(message)
    rows.push({ kind: 'unsent', key: message.id, message, failed: sending?.kind === 'notSent', words: outboxWords(sending) })
  }
  const all = [...rows, ...going.map(goingRow)]
  if (end?.hasNotes) all.push({ kind: 'notes', key: 'notes' })
  if (status && all.length > 0) all.push({ kind: 'status', key: 'status', status })
  if (end?.hasQueue) all.push({ kind: 'queue', key: 'queue' })
  return all
}

const goingRow = (going: Going): ChatRow => ({ kind: 'going', key: going.id, going })

/** All of a Bot's chat in one go, for where nothing is kept: the tests. */
export function wholeChat(thread: ChatThread): ChatRow[] {
  const { all: items, failure, isRunning, replyTimes } = thread.state
  const cardsAt = cardsIndex(items, null)
  return chatRows(thread, chatSaid({ items, load: thread.transcriptLoad, newLine: newLineOf(thread, thread.readableItems()), cardsAt, failure, times: replyTimes, isRunning, isForABot: isRunning && thread.turnIsForABot }))
}

/** The first message you hadn't read when you opened it. */
export function newLineOf({ newLine }: Pick<ChatThread | RoomThread, 'newLine'>, items: ReadableItem[]): number | null {
  const found = newLine ? newLineItem(newLine, items) : null
  return found === null ? null : Number(found)
}

export type AuthorOf = (memberId: string) => Author | null

/** A room: what's been said, who's said it, and what it came with. */
export function roomSaid({ items, load, newLine }: Said, room: RoomThread, authorOf: AuthorOf): ChatRow[] {
  const shown = items.filter((item) => !isToolActivity(item))
  const dates = dateLabels(shown)
  return shown.flatMap((item) => {
    const answered = item.content.kind === 'member' ? room.state.replyTo(item.id) : undefined
    const whose = answered && answered.memberId !== null ? authorOf(answered.memberId) : null
    return withLine(item.id === newLine, {
      kind: 'item',
      key: `${load}:${item.id}`,
      item,
      date: dates.get(item.id),
      joinsAbove: false,
      joinsBelow: false,
      author: item.content.kind === 'member' ? authorOf(item.content.id) : null,
      answers: answered ? { itemId: answered.itemId, author: answered.memberId === null ? 'You' : (whose?.name ?? room.state.name(answered.memberId)), color: whose?.color ?? null, text: answered.text } : null,
      files: room.state.files.get(item.id) ?? none,
      time: null,
      afterWork: false,
      spoken: {},
      cards: none,
      runs: none
    })
  })
}

/** What follows a room: yours on the way, who's replying, and what waits on you. */
export function roomRows(room: RoomThread, said: readonly ChatRow[], authorOf: AuthorOf, needsYou: boolean, going: readonly Going[] = []): ChatRow[] {
  const rows: ChatRow[] = [...said, ...room.pending.map((message): ChatRow => ({ kind: 'sending', key: message.id, message })), ...going.map(goingRow)]
  for (const id of [...room.working].sort()) {
    const author = authorOf(id)
    if (!author) continue
    // A lead's first turn on a message picks who answers it; the reply comes after.
    const picks = id === room.leadId && id === room.state.choosingLead
    rows.push({ kind: 'replying', key: `replying:${id}`, author, words: { text: picks ? `${author.name} is picking who answers…` : `${author.name} is replying…`, since: room.workingSince[id] } })
  }
  // An older gateway says only that someone is answering, not who.
  if (room.isBusy && room.working.size === 0) rows.push({ kind: 'replying', key: 'replying', author: null, words: { text: 'Bots are replying…' } })
  if (needsYou) rows.push({ kind: 'cards', key: 'cards' })
  return rows
}

/** The item a row is, to go to it. */
export function holds(row: ChatRow, item: number): boolean {
  return (row.kind === 'item' && row.item.id === item) || (row.kind === 'failure' && row.failure.noticeId === item) || (row.kind === 'exchange' && row.items.some(({ id }) => id === item))
}

/** Whether two rows look the same: what's said is worked out again with each message, and only one of its rows is new. */
export function sameRow(a: ChatRow, b: ChatRow): boolean {
  return a === b || sameFields(a, b, isAlike)
}

/** A row's cards and lines are listed anew each time, and are the same ones while they say the same. */
function isAlike(one: unknown, other: unknown): boolean {
  if (Array.isArray(one) && Array.isArray(other)) return one.length === other.length && one.every((each, index) => each === other[index] || (isPlain(each) && isPlain(other[index]) && sameFields(each, other[index], () => false)))
  return isPlain(one) && isPlain(other) && sameFields(one, other, () => false)
}

const isPlain = (value: unknown): value is object => typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype

function sameFields(a: object, b: object, otherwise: (a: unknown, b: unknown) => boolean): boolean {
  const [one, other] = [a, b] as [Record<string, unknown>, Record<string, unknown>]
  const names = Object.keys(one)
  return names.length === Object.keys(other).length && names.every((name) => one[name] === other[name] || otherwise(one[name], other[name]))
}
