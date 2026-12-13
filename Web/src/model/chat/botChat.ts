/**
 * Port of HermesKit/Chat/BotChat.swift (the canonical protocol only: the web speaks no other).
 *
 * Opens a profile's one long-lived conversation, the hidden session titled exactly "Bot Chat".
 * Mirrors the official app's rules: the chat is found by its exact title, a failed lookup is an
 * error rather than a reason to create one, and a chat is only created when the gateway says none
 * exists. Creating a second Bot Chat would split the Bot's conversation in two. On the canonical
 * protocol creating with the title finds an existing chat first, under the gateway's own lock.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { GatewayRPCError, InvalidResponse } from '@/gateway/channel'
import { at, bool, field, int, isObject, nonBlank, rows, str } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import type { PlainRequest } from '@/gateway/canonical'
import { type HistoryMessage, type InflightTurn, parseHistory } from '@/model/chat/transcriptItem'

export const botChatTitle = 'Bot Chat'

export interface Opened {
  /** The live session ID: what `prompt.submit` takes and gateway events carry. */
  sessionId: string
  /** The stored session's ID, which plugins' hooks see: the canonical protocol's `stored_session_id`. */
  storedId: string | null
  history: HistoryMessage[]
  running: boolean
  /** The history was too long for the gateway to send, so only its newest messages, or only new ones, show. */
  historyOmitted: boolean
  /** The turn still running when the app attached, if any. */
  inflight: InflightTurn | null
  /** Questions (approvals, clarify, masked prompts) the gateway asked earlier and still waits on. */
  openRequests: PlainRequest[]
  /** The session's model and reasoning level, as `session.info` reports them. */
  info: unknown
  /** The chat's to-do list, when it has one. */
  todoState: unknown
  /** Apps the Bot is waiting for you to connect (`connection.request`'s payload). */
  pendingConnection: unknown
  /** The session's own event numbering. */
  replayEpoch: string | null
  /** The newest event the snapshot holds, in the session's numbering. */
  lastSequence: number | null
  /** The snapshot's `pending`, `running` and `queue_held`: what's queued behind the running turn. */
  queue: unknown
}

/** Where a chat left off when the link dropped: its live session and the newest event it saw. */
export interface RejoinPoint {
  sessionId: string
  epoch: string
  sequence: number
}

/** `knownId` is the stored Bot Chat ID from the roster, when the gateway reported one. */
export async function openBotChat(profile: string, knownId: string | null, link: Link): Promise<Opened> {
  const target = knownId ?? (await findBotChat(profile, link))
  if (target !== null) return resumeBotChat(profile, target, link)
  return createBotChat(profile, link)
}

export async function findBotChat(profile: string, link: Link): Promise<string | null> {
  const result = await link.request('session.list', { profile, title: botChatTitle, include_hidden: true })
  const row = rows(field(result, 'sessions'))[0]
  if (row === undefined) return null
  return str(field(row, 'resolved_id')) ?? str(field(row, 'id')) ?? null
}

export async function resumeBotChat(profile: string, sessionId: string, link: Link): Promise<Opened> {
  let omitted = false
  let result: unknown
  try {
    result = await link.request('session.resume', { profile, session_id: sessionId })
  } catch (error) {
    if (!(error instanceof GatewayRPCError && error.code === 4130)) throw error
    // The gateway refuses to send a transcript over its size limit; attach without it.
    result = await link.request('session.resume', { profile, session_id: sessionId, omit_messages: true })
    omitted = true
  }
  const opened = openedFrom(result, omitted)
  if (opened.historyOmitted && opened.history.length === 0) {
    const newest = await newestMessages(profile, opened.sessionId, link)
    if (newest) opened.history = newest
  }
  return opened
}

/**
 * The newest messages of a chat too long to attach with its history, read without attaching
 * (`session.transcript`, Hermes 0.23.1 and later). `null` from a gateway without it.
 */
export async function newestMessages(profile: string, sessionId: string, link: Link): Promise<HistoryMessage[] | null> {
  try {
    const result = await link.request('session.transcript', { profile, session_id: sessionId, order: 'latest', limit: 200 })
    const list = field(result, 'rows')
    if (!Array.isArray(list)) return null
    // Only messages: a compaction row is a summary written for the session picker.
    return parseHistory(list.filter((row) => (str(field(row, 'row_kind')) ?? 'message') === 'message'))
  } catch {
    return null
  }
}

/**
 * Attaches again to the session the chat was attached to before the link dropped, without sending
 * the transcript the chat already holds: only the events it missed. Hermes's own reconnect
 * (`session.events.since`, then `session.resume` with `omit_messages`): the replay marks the
 * connection's place, and the resume sends what came after it ahead of its reply. `null` when the
 * gateway no longer has everything since `point`, after a restart, or a chat left far behind, and
 * the chat has to load in full. On Hermes 1.0 the link's `client.hello` may have read the replay
 * already (`GatewayLink.takeHelloWindow`), and set the same place.
 */
export async function catchUpBotChat(profile: string, point: RejoinPoint, link: Link): Promise<{ opened: Opened; missed: GatewayEvent[] } | null> {
  if (!link.replayed) return null
  const held = link.takeHelloWindow?.(point) ?? null
  if (held?.kind === 'gone') return null
  const replay =
    held?.kind === 'events'
      ? held.window
      : await link.request('session.events.since', { profile, session_id: point.sessionId, replay_epoch: point.epoch, last_sequence: point.sequence })
  if (bool(field(replay, 'snapshot_required')) === true || bool(field(replay, 'truncated')) === true) return null
  if (str(field(replay, 'replay_epoch') ?? field(replay, 'epoch')) !== point.epoch) return null
  // Taken in before the resume, whose frames come after these and would make them look seen.
  const missed = link.replayed(field(replay, 'events'))
  const result = await link.request('session.resume', { profile, session_id: point.sessionId, omit_messages: true })
  const opened = openedFrom(result, true)
  // Resumed into another session, as after a compression: the transcript on screen isn't its.
  if (opened.sessionId !== point.sessionId || opened.replayEpoch !== point.epoch) return null
  return { opened, missed }
}

/** An attach's snapshot, in the legacy shape the link translates the canonical one into. */
export function openedFrom(result: unknown, omitted = false): Opened {
  const live = str(field(result, 'session_id'))
  if (live === undefined) throw new InvalidResponse()
  const requests = rows(field(result, 'open_requests')).flatMap((entry): PlainRequest[] => {
    const id = str(field(entry, 'id'))
    const method = str(field(entry, 'method'))
    if (id === undefined || method === undefined) return []
    const params = field(entry, 'params')
    return [{ id, method, params: isObject(params) ? params : {} }]
  })
  const turn = field(result, 'inflight')
  const inflight: InflightTurn | null = isObject(turn)
    ? {
        user: str(turn.user) ?? '',
        assistant: str(turn.assistant) ?? '',
        displayKind: str(turn.display_kind),
        displayText: str(at(turn, 'display_metadata', 'display_text'))
      }
    : null
  const pending = field(result, 'pending')
  return {
    sessionId: live,
    storedId: nonBlank(str(field(result, 'stored_session_id') ?? field(result, 'session_key'))) ?? live,
    history: parseHistory(field(result, 'messages')),
    running: bool(field(result, 'running')) ?? false,
    historyOmitted: omitted || bool(field(result, 'messages_omitted')) === true,
    inflight,
    openRequests: requests,
    info: field(result, 'info') ?? null,
    todoState: field(result, 'todo_state') ?? null,
    pendingConnection: field(result, 'pending_connection') ?? null,
    replayEpoch: str(field(result, 'replay_epoch')) ?? null,
    lastSequence: int(field(result, 'last_sequence')) ?? null,
    // `queue_held` only from a gateway that can hold its queue on Stop (Hermes 1.0).
    queue: pending === undefined ? null : { pending, running: field(result, 'running') ?? false, ...(field(result, 'queue_held') === undefined ? {} : { queue_held: field(result, 'queue_held') }) }
  }
}

/** Creating with the title: maybe a chat another app made meanwhile, with its history. */
export async function createBotChat(profile: string, link: Link): Promise<Opened> {
  const created = await link.request('session.create', { profile, title: botChatTitle, hidden: true, follow_profile_config: true })
  return openedFrom(created)
}
