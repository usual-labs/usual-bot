/**
 * What a chat or a room shows, in order, worked out by the web's own rules (`transcriptRows.ts`).
 * What's said is worked out once and kept (`chatSaid`): a reply on its way changes the end of the
 * list often, and a long chat's hundreds of messages with it would be work for nothing.
 */
import type { MemberColor } from '@/features/rooms/memberColor'
import { dateLabels } from '@/features/thread/dateLabels'
import { outboxWords } from '@/features/thread/outboxWords'
import { cardsIndex, isToolActivity, shownItem, spokenTexts, transcriptRows, type WorkingWords, workingWords } from '@/features/thread/transcriptRows'
import { allExchanges, type BotExchange } from '@/model/chat/botTalk'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Helper, Todo } from '@/model/chat/liveActivity'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import { newLineItem, type ReadableItem } from '@/model/chat/readState'
import type { ReplyTime } from '@/model/chat/replyTime'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { TurnFailure } from '@/model/chat/turnFailure'
import type { Contact } from '@/model/contact'
import type { PendingRoomMessage } from '@/model/rooms/roomContext'
import type { RoomFile } from '@/model/rooms/roomMessages'
import type { RoomThread } from '@/model/rooms/RoomThread'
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

export interface ItemRow {
  kind: 'item'
  key: string
  item: TranscriptItem
  date: string | undefined
  joinsAbove: boolean
  joinsBelow: boolean
  /** The NEW line goes over it. */
  isNew: boolean
  /** Rooms: who said it, and what of someone's it answers. */
  author: Author | null
  answers: { itemId: number; author: string; color: MemberColor | null; text: string } | null
  files: readonly RoomFile[]
  /** Advanced: how long the reply took. */
  time: ReplyTime | null
  /** Its audio files' words, by path. */
  spoken: Record<string, string>
  /** The newest line of work, while it goes on: what the Bot is doing now. */
  working?: WorkingWords
}

/** One line of a conversation's list. */
export type ChatRow =
  | ItemRow
  /** Another Bot's message and everything done for it, in one line. */
  | { kind: 'exchange'; key: string; exchange: BotExchange; items: readonly TranscriptItem[]; date: string | undefined; isNew: boolean; isRunning: boolean }
  /** Advanced: how far the Bot is with its steps, and who helps it. What it's writing isn't shown: a reply comes once it's whole. */
  | { kind: 'live'; key: 'live'; todos: readonly Todo[]; helpers: readonly Helper[] }
  /** Yours, not with the gateway yet: what you send goes behind these, so they have to show. */
  | { kind: 'unsent'; key: string; message: QueuedMessage; failed: boolean; words: string }
  /** What waits on you. */
  | { kind: 'cards'; key: 'cards' }
  /** The last reply didn't finish: what happened, where its notice would be. */
  | { kind: 'failure'; key: string; failure: TurnFailure; date: string | undefined }
  /** Shared from another app, and not with the gateway yet. */
  | { kind: 'going'; key: string; going: Going }
  /** Rooms: yours, until the room has it. */
  | { kind: 'sending'; key: string; message: PendingRoomMessage }
  /** Rooms: a member at work, or `null` for "someone". */
  | { kind: 'replying'; key: string; author: Author | null; words: WorkingWords }

interface Said {
  items: readonly TranscriptItem[]
  /** Another copy of the chat numbers its items afresh. */
  load: number
  advanced: boolean
  newLine: number | null
}

/** Each item's place among the ones shown: whether a reply joins the replies either side of it. `joins` of the web, for all of them in one go. */
function joining(items: readonly TranscriptItem[], dates: ReadonlyMap<number, string>, advanced: boolean): Map<number, { above: boolean; below: boolean }> {
  const found = new Map<number, { above: boolean; below: boolean }>()
  let before: TranscriptItem | null = null
  for (const item of items) {
    if (!advanced && isToolActivity(item)) continue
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
  /** The turn running is one for another Bot. */
  isForABot: boolean
}

/** A Bot's chat: what's been said, with a place for its cards. */
export function chatSaid({ items, load, advanced, newLine, cardsAt, failure, times, isForABot }: ChatSaid): ChatRow[] {
  const dates = dateLabels(advanced ? items : items.filter((item) => !isToolActivity(item)))
  const joined = joining(items, dates, advanced)
  return transcriptRows(items, cardsAt, 0, allExchanges(items), advanced).flatMap((row): ChatRow[] => {
    if (row.kind === 'cards') return [{ kind: 'cards', key: 'cards' }]
    if (row.kind === 'exchange') {
      const inside = items.slice(row.exchange.start, row.exchange.end)
      return [{ kind: 'exchange', key: `${load}:${row.id}`, exchange: row.exchange, items: inside, date: dates.get(row.id), isNew: inside.some((item) => item.id === newLine), isRunning: isForABot && row.exchange.end === items.length }]
    }
    if (row.kind !== 'item') return []
    const date = dates.get(row.id)
    if (failure?.noticeId === row.id) return [{ kind: 'failure', key: `failure:${row.id}`, failure, date }]
    const item = shownItem(items, row.index)
    const { above, below } = joined.get(row.id) ?? apart
    return [{ kind: 'item', key: `${load}:${row.id}`, item, date, joinsAbove: above, joinsBelow: below, isNew: row.id === newLine, author: null, answers: null, files: none, time: advanced ? (times[row.id] ?? null) : null, spoken: spokenTexts(item, items, row.index) }]
  })
}

const none: readonly RoomFile[] = []

/** What follows a Bot's chat: how far it is, and yours that wait. That it's working is under its name, not here. The cards are among what's said. */
export function chatRows(thread: ChatThread, said: readonly ChatRow[], cardsAt: number, advanced: boolean, going: readonly Going[] = []): ChatRow[] {
  const { state } = thread
  // Waiting on you with nothing said since, it isn't thinking.
  const isThinking = state.isRunning && !thread.turnIsForABot && (!thread.needsYou || cardsAt < state.all.length)
  const isTold = state.items.at(-1)?.content.kind === 'activity' && advanced
  const doing = isTold && isThinking ? workingWords(state) : null
  const { todos, helpers } = advanced && !thread.turnIsForABot ? { todos: state.live.countedTodos, helpers: state.live.helpers } : { todos: [], helpers: [] }
  const live: ChatRow[] = state.isRunning && (todos.length > 0 || helpers.length > 0) ? [{ kind: 'live', key: 'live', todos, helpers }] : []
  // What's live follows the newest message, so it's above cards nothing has followed yet.
  const rows: ChatRow[] = said.filter((row) => row.kind !== 'cards')
  const newest = rows.at(-1)
  if (doing && newest?.kind === 'item') rows[rows.length - 1] = { ...newest, working: doing }
  const cards = said.findIndex((row) => row.kind === 'cards')
  if (!thread.needsYou || cards < 0) rows.push(...live)
  else if (cards === said.length - 1) rows.push(...live, said[cards]!)
  else {
    rows.splice(cards, 0, said[cards]!)
    rows.push(...live)
  }
  for (const message of thread.outbox) {
    const status = thread.outboxStatus(message)
    rows.push({ kind: 'unsent', key: message.id, message, failed: status?.kind === 'notSent', words: outboxWords(status) })
  }
  return [...rows, ...going.map(goingRow)]
}

const goingRow = (going: Going): ChatRow => ({ kind: 'going', key: going.id, going })

/** All of a Bot's chat in one go, for where nothing is kept: the tests. */
export function wholeChat(thread: ChatThread, advanced = false): ChatRow[] {
  const { all: items, failure, replyTimes } = thread.state
  const cardsAt = cardsIndex(items, null)
  return chatRows(thread, chatSaid({ items, load: thread.transcriptLoad, advanced, newLine: newLineOf(thread, thread.readableItems()), cardsAt, failure, times: replyTimes, isForABot: thread.state.isRunning && thread.turnIsForABot }), cardsAt, advanced)
}

/** The first message you hadn't read when you opened it. */
export function newLineOf({ newLine }: Pick<ChatThread | RoomThread, 'newLine'>, items: ReadableItem[]): number | null {
  const found = newLine ? newLineItem(newLine, items) : null
  return found === null ? null : Number(found)
}

export type AuthorOf = (memberId: string) => Author | null

/** A room: what's been said, who's said it, and what it came with. */
export function roomSaid({ items, load, advanced, newLine }: Said, room: RoomThread, authorOf: AuthorOf): ChatRow[] {
  const shown = advanced ? items : items.filter((item) => !isToolActivity(item))
  const dates = dateLabels(shown)
  return shown.map((item) => {
    const answered = item.content.kind === 'member' ? room.state.replyTo(item.id) : undefined
    const whose = answered && answered.memberId !== null ? authorOf(answered.memberId) : null
    return {
      kind: 'item',
      key: `${load}:${item.id}`,
      item,
      date: dates.get(item.id),
      joinsAbove: false,
      joinsBelow: false,
      isNew: item.id === newLine,
      author: item.content.kind === 'member' ? authorOf(item.content.id) : null,
      answers: answered ? { itemId: answered.itemId, author: answered.memberId === null ? 'You' : (whose?.name ?? room.state.name(answered.memberId)), color: whose?.color ?? null, text: answered.text } : null,
      files: room.state.files.get(item.id) ?? none,
      time: null,
      spoken: {}
    }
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
  return a === b || sameFields(a, b, (one, other) => isPlain(one) && isPlain(other) && sameFields(one, other, () => false))
}

const isPlain = (value: unknown): value is object => typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype

function sameFields(a: object, b: object, otherwise: (a: unknown, b: unknown) => boolean): boolean {
  const [one, other] = [a, b] as [Record<string, unknown>, Record<string, unknown>]
  const names = Object.keys(one)
  return names.length === Object.keys(other).length && names.every((name) => one[name] === other[name] || otherwise(one[name], other[name]))
}
