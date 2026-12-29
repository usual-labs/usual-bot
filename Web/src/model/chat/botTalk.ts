/**
 * Bots talking to each other with Hermes's `message_agent` (`tools/bot_mode_dm.py`): the message a
 * chat's Bot sent (`BotAsk`), what came back (`BotAnswer`), the exchange another Bot's message
 * started here (`BotExchange`), and Hermes's record of messages still unanswered (`BotDelivery`).
 */
import { bool, field, rows, str } from '@/gateway/json'
import type { Contact } from '@/model/contact'
import { friendlyName } from '@/model/roster/profileRow'
import type { ProcessReport } from '@/model/chat/resultReports'
import type { StepState, TranscriptItem } from '@/model/chat/transcriptItem'

export const botAskToolName = 'message_agent'

/**
 * A message this chat's Bot sent other Bots. Hermes delivers it into each one's Bot Chat and hands
 * back a receipt at once; the answer comes later, as a background process finishing (`BotAnswer`).
 */
export interface BotAsk {
  /** The tool call's ID. */
  id: string
  /** Who it went to, as the Bot named them and without `@`: a profile, a Bot's name, or a `peer/agent` on another gateway. */
  to: string[]
  message: string
  /** `false` for a note: nothing comes back. */
  wantsReply: boolean
  state: StepState
  /** Why Hermes didn't send it, such as a chain of Bots that ran too long. */
  error?: string
}

/** A `message_agent` call's arguments; `null` for one that only cancels an earlier message. */
export function parseBotAsk(id: string, args: unknown): BotAsk | null {
  if (args === undefined || args === null || str(field(args, 'cancel'))?.trim()) return null
  const target = str(field(args, 'target'))
  if (!target?.trim()) return null
  const to = target
    .split(',')
    .map((part) => part.trim().replace(/^@+/, ''))
    .filter((name) => name !== '')
  if (to.length === 0) return null
  // Models send `expects_reply` as a bool or spelt out.
  const reply = field(args, 'expects_reply')
  const note = bool(reply) === false || str(reply)?.toLowerCase() === 'false'
  return { id, to, message: str(field(args, 'message')) ?? '', wantsReply: !note, state: 'running' }
}

/** What Hermes answered the call with: a receipt, or why it sent nothing. */
export function readBotAskResult(ask: BotAsk, result: unknown): BotAsk {
  let value = result
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      value = null
    }
  }
  const error = str(field(value, 'error'))
  if (error?.trim()) return { ...ask, state: 'failed', error }
  return { ...ask, state: 'done' }
}

export type BotAnswerOutcome =
  /** Its final reply, Markdown. */
  | { kind: 'answered'; text: string }
  /** It finished its turn without a reply. */
  | { kind: 'silent' }
  /** It finished, but the reply didn't reach this chat: Hermes cut a long one-line report to nothing (NousResearch/hermes-agent#152075). */
  | { kind: 'lost' }
  /** It didn't answer in time; the request is still on its side. */
  | { kind: 'pending'; reason: string }
  /** It never answered, and why. */
  | { kind: 'failed'; reason: string }

/** What came back from the Bots a `BotAsk` went to: one answer each. */
export interface BotAnswer {
  /** The Bot's profile or `peer/agent`, without `@`; empty when Hermes didn't say. */
  from: string
  outcome: BotAnswerOutcome
}

/**
 * The answers a background process's notice carries, when it's the one `message_agent` started
 * (`--run-delivery` for one Bot, `--fan-out` for several); `null` for any other process. It prints
 * one JSON line, after anything the runner's tools printed first.
 */
export function parseBotAnswers(report: ProcessReport): BotAnswer[] | null {
  if (!report.command.includes('bot_mode_dm.py') || !(report.command.includes('--run-delivery') || report.command.includes('--fan-out'))) return null
  const line = report.output
    .split('\n')
    .filter((text) => text !== '')
    .reverse()
    .find((text) => text.startsWith('{'))
  let json: unknown
  if (line !== undefined) {
    try {
      json = JSON.parse(line)
    } catch {
      json = undefined
    }
  }
  if (json === undefined) {
    // Nothing to read: Hermes cut it, or the runner died before printing.
    return [{ from: profileIn(report.command), outcome: report.exitCode === 0 ? { kind: 'lost' } : { kind: 'failed', reason: '' } }]
  }
  const replies = field(json, 'replies')
  if (Array.isArray(replies)) return replies.map((entry) => ({ from: handle(str(field(entry, 'to'))) ?? '', outcome: outcomeOf(entry) }))
  return [{ from: handle(str(field(json, 'outcome'))) ?? profileIn(report.command), outcome: outcomeOf(json) }]
}

function outcomeOf(entry: unknown): BotAnswerOutcome {
  const error = str(field(entry, 'error'))
  const reason = error?.trim() ? error : (str(field(entry, 'outcome')) ?? '')
  switch (str(field(entry, 'status'))) {
    case 'settled': {
      const reply = str(field(entry, 'reply'))
      return reply?.trim() ? { kind: 'answered', text: reply } : { kind: 'silent' }
    }
    case 'queued':
    case 'claimed':
    case 'pending':
    case 'ambiguous':
      return { kind: 'pending', reason: str(field(entry, 'outcome')) ?? reason }
    case 'cancelled':
      return { kind: 'failed', reason: 'The request was cancelled.' }
    default:
      return { kind: 'failed', reason }
  }
}

/** `@dr-eggbot answered.` → `dr-eggbot`: Hermes's outcome sentence starts with who it was. */
function handle(text: string | undefined): string | null {
  if (!text?.startsWith('@')) return null
  const name = /^[^\s,]*/.exec(text.slice(1))?.[0] ?? ''
  return name === '' ? null : name
}

/** The profile a delivery ran in: `… hermes -p <profile>`. */
function profileIn(command: string): string {
  const words = command.split(/\s+/).filter(Boolean)
  const flag = words.lastIndexOf('-p')
  return flag >= 0 && flag + 1 < words.length ? words[flag + 1] : ''
}

// MARK: - Exchanges

/** Whether this item begins a turn, rather than being part of the one before. */
export function startsTurn(item: TranscriptItem): boolean {
  switch (item.content.kind) {
    case 'user':
    case 'botMessage':
    case 'botAnswer':
    case 'result':
    case 'routine':
    case 'background':
      return true
    case 'pluginCard':
      // Not a turn, but Hermes writes it between turns, so it isn't part of the one before.
      return true
    case 'notice':
      // A goal's own turn; other notices belong to the turn they're in.
      return item.content.text === 'Carried on with the goal'
    default:
      return false
  }
}

/**
 * A message from another Bot that started a turn in this chat, and what this Bot did for it. The
 * chat folds the lot into one line: the Bot's reply goes back to the other Bot, not to you.
 */
export interface BotExchange {
  /** The other Bot's name, as Hermes signed the message. */
  from: string
  /** A note wanting no reply. */
  isNote: boolean
  /** The other Bot's message, then what this one did for it: `[start, end)`. */
  start: number
  end: number
}

/** Between two replies with no tool used in between: a turn's own come within seconds. */
const repliesApartMs = 60_000
/** Before anything else that follows. A tool can take ten minutes before the history dates it (Hermes's limit in a turn). */
const quietMs = 30 * 60_000

/**
 * Hears an exchange's rows in order, and says when one belongs to a later turn. A turn Hermes starts by itself,
 * such as a reminder's, has a prompt it leaves out of the history, so its words come right after the exchange's,
 * days later: only the time between tells them apart.
 */
export class ExchangeEnd {
  private replied = false

  /** `last`: when the other Bot wrote, then when this one last had nothing left to do. `null` while it's at work, whose end has no time of its own. */
  constructor(private last: number | null) {}

  /** `other`: a line the app or Hermes put in. */
  isPast(what: 'reply' | 'work' | 'other', date: number | null): boolean {
    const apart = this.last === null || date === null ? 0 : date - this.last
    if (apart > (what === 'reply' && this.replied ? repliesApartMs : quietMs)) return true
    if (what === 'other') return false
    this.replied = what === 'reply'
    this.last = what === 'reply' ? date : null
    return false
  }
}

function whatItIs({ content }: TranscriptItem): 'reply' | 'work' | 'other' {
  if (content.kind === 'assistant') return 'reply'
  return content.kind === 'activity' || content.kind === 'botAsk' || content.kind === 'approvals' ? 'work' : 'other'
}

/** The exchange that `items[start]` begins, if it's another Bot's message: to the next thing that starts a turn, or to a turn nothing shown started (`ExchangeEnd`). */
function exchangeAt(start: number, items: readonly TranscriptItem[]): BotExchange | null {
  const { content, date } = items[start]
  if (content.kind !== 'botMessage') return null
  const ending = new ExchangeEnd(date)
  let end = start + 1
  while (end < items.length && !startsTurn(items[end]) && !ending.isPast(whatItIs(items[end]), items[end].date)) end++
  return { from: content.from, isNote: content.isNote, start, end }
}

/** The exchanges in a chat. */
export function allExchanges(items: readonly TranscriptItem[]): BotExchange[] {
  return items.flatMap((_, index) => exchangeAt(index, items) ?? [])
}

/** The exchange the chat's newest items belong to, if they're one. */
export function lastExchange(items: readonly TranscriptItem[]): BotExchange | null {
  const start = items.findLastIndex(startsTurn)
  const exchange = start < 0 ? null : exchangeAt(start, items)
  return exchange?.end === items.length ? exchange : null
}

/** The tool calls the Bot made for it. */
export function exchangeSteps(exchange: BotExchange, items: readonly TranscriptItem[]): number {
  return items.slice(exchange.start, exchange.end).reduce((count, item) => {
    if (item.content.kind === 'activity') return count + item.content.steps.length
    if (item.content.kind === 'botAsk') return count + 1
    return count
  }, 0)
}

/** What the sidebar and the line say about it. */
export function exchangeSummary(exchange: BotExchange, running: boolean): string {
  if (running) return `Working for ${exchange.from}…`
  return exchange.isNote ? `Note from ${exchange.from}` : `Talked with ${exchange.from}`
}

// MARK: - Deliveries

/**
 * A message this chat's Bot sent another Bot on the same gateway that hasn't been answered yet, as
 * Hermes keeps it (`bot_delivery.list`, Hermes 0.23.3 and later).
 */
export interface BotDelivery {
  /** The other Bot's profile, and its @-handle. */
  target: string
  handle: string
  /** The start of the message, whitespace squeezed, ending in `…` when cut. */
  preview: string
}

const openDeliveryStates = new Set(['queued', 'claimed', 'working', 'waiting_on_you'])

/** `null` for one that failed: nothing is coming back from it. */
export function parseBotDelivery(row: unknown): BotDelivery | null {
  const state = str(field(row, 'state'))
  const target = str(field(row, 'target'))
  if (state === undefined || !openDeliveryStates.has(state) || !target?.trim()) return null
  return { target: target.toLowerCase(), handle: (str(field(row, 'target_handle')) ?? target).toLowerCase(), preview: str(field(row, 'preview')) ?? '' }
}

export function parseBotDeliveries(result: unknown): BotDelivery[] | null {
  const list = field(result, 'deliveries')
  return Array.isArray(list) ? rows(list).map(parseBotDelivery).filter((row): row is BotDelivery => row !== null) : null
}

/** The ways a `message_agent` target can name a Bot here: `hermes` is the default profile, and `Dr. Foo` is `dr-foo`. */
function deliveryNames(target: string): Set<string> {
  const wanted = target.toLowerCase()
  const slug = wanted.split(/[^\p{L}\p{N}]+/u).filter(Boolean).join('-')
  return new Set([wanted, slug, wanted === 'hermes' ? 'default' : wanted])
}

/** Whether `delivery` is `ask`, to one of its Bots. The preview tells two messages to the same Bot apart. */
export function deliveryCovers(delivery: BotDelivery, ask: BotAsk): boolean {
  const its = new Set([delivery.target, delivery.handle])
  if (!ask.to.some((name) => [...deliveryNames(name)].some((value) => its.has(value)))) return false
  const start = delivery.preview.endsWith('…') ? delivery.preview.slice(0, -1) : delivery.preview
  const message = ask.message.split(/\s+/).filter(Boolean).join(' ')
  return start === '' || message.startsWith(start)
}

/** A `peer/agent` on another gateway: this gateway keeps no delivery for it. */
export function isRemoteTarget(target: string): boolean {
  return target.includes('/')
}

/** Hermes gives up waiting for an answer after 30 minutes (`_LIVE_WAIT_MAX_SECONDS`). */
export const answerWindowMs = 32 * 60 * 1000

/**
 * The messages in `items` still waiting for an answer. History keeps no receipt, so each answer is
 * matched to the earliest message waiting on that Bot, or on anyone. With what Hermes says is still
 * unanswered (`deliveries`), a message to a Bot on this gateway waits exactly while Hermes lists it;
 * one to another gateway's Bot still waits at most `answerWindowMs`. `checked`: the messages already
 * sent when `deliveries` was read; one sent since waits by the clock. `null` takes every one as checked.
 */
export function waitingAsks(items: readonly TranscriptItem[], now = Date.now(), deliveries: BotDelivery[] | null = null, checked: Set<string> | null = null): Set<string> {
  const open: Array<{ ask: BotAsk; listed: boolean }> = []
  for (const item of items) {
    const content = item.content
    if (content.kind === 'botAsk' && content.ask.wantsReply && content.ask.state !== 'failed') {
      const ask = content.ask
      const listed = deliveries !== null && !ask.to.every(isRemoteTarget) && checked?.has(ask.id) !== false
      if (!listed && item.date !== null && now - item.date > answerWindowMs) continue
      open.push({ ask, listed })
    } else if (content.kind === 'botAnswer') {
      const from = new Set(content.answers.map((answer) => answer.from.toLowerCase()))
      let index = open.findIndex((entry) => entry.ask.to.some((name) => from.has(name.toLowerCase())))
      if (index < 0 && open.length > 0) index = 0
      if (index >= 0) open.splice(index, 1)
    }
  }
  return new Set(open.filter((entry) => !entry.listed || deliveries?.some((delivery) => deliveryCovers(delivery, entry.ask)) === true).map((entry) => entry.ask.id))
}

// MARK: - Naming Bots

/** The Bot a `message_agent` target or answer names: its profile, its name or its @-handle. `null` for a Bot on another gateway. */
export function botNamed(contacts: Contact[], handleText: string): Contact | null {
  const wanted = handleText.replace(/^@+/, '').toLowerCase()
  if (wanted === '') return null
  const profile = wanted === 'hermes' ? 'default' : wanted
  const slug = (name: string) => name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join('-')
  return (
    contacts.find((contact) => (contact.details?.profile ?? contact.id).toLowerCase() === profile) ??
    contacts.find((contact) => contact.name.toLowerCase() === wanted || slug(contact.name) === wanted) ??
    null
  )
}

/** What to call that Bot: its name here, or one made from the handle. */
export function botDisplayName(contacts: Contact[], handleText: string): string {
  const contact = botNamed(contacts, handleText)
  if (contact) return contact.name
  if (handleText === '') return 'The other Bot'
  return handleText.includes('/') ? handleText : friendlyName(handleText)
}

