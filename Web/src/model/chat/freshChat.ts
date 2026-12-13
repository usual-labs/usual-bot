/**
 * Port of HermesKit/Chat/ChatThread+FreshChat.swift and HermesKit/Stores/AppModel+FreshChat.swift:
 * starting a Bot Chat over, Hermes's own way. Its Desktop archives the Bot Chat, which retires the
 * chat's "Bot Chat" name, and the next open makes a new one under that name. Routines, other Bots
 * and the official app follow the new one; the old session stays on the gateway, archived, and reads
 * back by its ID, which this browser keeps (`ChatKeeps`) to list it in the Bot's profile.
 *
 * Bot Chats only: a room has no session of its own to retire. The web speaks only Hermes's canonical
 * protocol, so it's always on the listener where archiving retires a Bot Chat (the Mac's
 * `queuesOnGateway`).
 */
import { randomUuid } from '@vendor/hermes/session-http-mutations'
import { errorWords } from '@/gateway/errors'
import { type GatewayHTTP, GatewayHTTPFailure } from '@/gateway/http'
import { field, str } from '@/gateway/json'
import type { ChatThread } from '@/model/chat/ChatThread'
import { chatKeeps } from '@/model/chat/chatKeeps'
import { type EarlierChat, type EarlierTranscript, earlierPageLimit } from '@/model/chat/earlierChat'
import { NewLineKeeper } from '@/model/chat/readState'
import { ThreadState } from '@/model/chat/threadState'
import type { HistoryMessage, TranscriptItem } from '@/model/chat/transcriptItem'
import { type Contact, profileOf } from '@/model/contact'
import { attachToGateways } from '@/model/gateway/attachments'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'

export const freshChatWords = {
  unsupported: 'This gateway can’t start a new chat. Update Hermes, then try again.',
  chatGone: 'The gateway no longer has this chat. Wait for it to reconnect, then try again.',
  keptSameChat: 'This gateway kept the same chat. Update Hermes to start a new one.'
}

/** Why a chat couldn't start over, in words. */
export class FreshChatError extends Error {
  constructor(
    readonly kind: 'unsupported' | 'chatGone' | 'unavailable',
    message: string
  ) {
    super(message)
  }
}

/** Per gateway: the Bot Chats starting over now, and what was last looked up about each attached one. */
export class FreshChats extends Observable {
  private starting = new Set<string>()
  /** @internal Each chat's stored chat and the roster's, as last looked up (`checkRetiredChats`). */
  readonly checked = new Map<string, string>()

  isStarting(id: string): boolean {
    return this.starting.has(id)
  }

  /** @internal */
  setStarting(id: string, starting: boolean) {
    if (starting === this.starting.has(id)) return
    if (starting) this.starting.add(id)
    else this.starting.delete(id)
    this.changed()
  }
}

const states = new WeakMap<GatewayModel, FreshChats>()

export function freshChats(model: GatewayModel): FreshChats {
  let found = states.get(model)
  if (!found) {
    found = new FreshChats()
    states.set(model, found)
  }
  return found
}

/** Whether New Chat is offered: in a Bot Chat. */
export function offersNewChat(contact: Contact, thread: ChatThread | null): thread is ChatThread {
  return contact.kind === 'agent' && thread !== null
}

/** Why New Chat can't start now, in words; `null` when it can. */
export function newChatUnavailable(model: GatewayModel, thread: ChatThread, agentName: string): string | null {
  if (freshChats(model).isStarting(thread.contactId)) return 'A new chat is starting.'
  if (thread.phase !== 'ready' || !thread.isAttached) return 'Connect to your gateway to start a new chat.'
  // What Hermes holds for this session would be left behind in it, so it ends first.
  if (thread.state.isRunning || thread.isBusy || thread.isRewinding) return `${agentName} is still working. Start a new chat once it’s done, or stop it.`
  if (thread.activity === 'needsYou') return `${agentName} is waiting for you. Answer it first.`
  if (thread.queue.some((item) => !item.isHeld)) return 'Messages are waiting to go. Send or remove them first.'
  return null
}

/**
 * What File ▸ New Chat… (⌥⌘N in Usual Bot Desktop) does for the chat on screen: ask to start
 * over, or say why it can't now, where the Mac app dims the item. `null` with no Bot Chat on screen.
 */
export function newChatRequest(model: GatewayModel, contactId: string | null): { contact: Contact; thread: ChatThread } | { reason: string } | null {
  const contact = contactId ? model.contact(contactId) : undefined
  const thread = contact?.kind === 'agent' ? model.existingThread(contact.id) : null
  if (!contact || !offersNewChat(contact, thread)) return null
  const reason = newChatUnavailable(model, thread, contact.name)
  return reason === null ? { contact, thread } : { reason }
}

/**
 * Retires the chat on the gateway and opens the Bot's new one. The Bot no longer sees what was
 * said; this browser keeps the old chat, readable from the profile. Throws `FreshChatError` with the
 * reason when it can't start now, as when the Bot got busy between asking and confirming.
 */
export async function startNewChat(model: GatewayModel, contact: Contact, thread: ChatThread): Promise<void> {
  if (!offersNewChat(contact, thread)) throw new FreshChatError('unsupported', freshChatWords.unsupported)
  const reason = newChatUnavailable(model, thread, contact.name)
  if (reason) throw new FreshChatError('unavailable', reason)
  let id = thread.storedSessionId
  if (id === null && model.isDemo) id = `demo-earlier-${contact.id}-${randomUuid().slice(0, 8)}`
  if (id === null) throw new Error(errorWords.invalidResponse)
  const earlier: EarlierChat = {
    id,
    endedAt: Date.now(),
    startedAt: thread.state.items.find((item) => item.date !== null)?.date ?? null,
    preview: thread.sidebar.line?.text ?? null
  }
  const fresh = freshChats(model)
  fresh.setStarting(contact.id, true)
  try {
    if (model.isDemo) demoEarlierChats.set(id, thread.state.items)
    else await retire(model, id, profileOf(contact))
    startedOver(model, contact.id, thread, earlier)
  } finally {
    fresh.setStarting(contact.id, false)
  }
}

/**
 * The chat on screen was retired, here or elsewhere: it's kept as an earlier chat, and what belonged
 * to it goes. Its draft, snooze and alerts are the Bot's, so they stay; pins were of its messages, so
 * they go. Messages held in this browser stay, for the new chat.
 */
export function startedOver(model: GatewayModel, contactId: string, thread: ChatThread, earlier: EarlierChat) {
  const keeps = chatKeeps(model)
  const kept = keeps.earlier(contactId)
  if (!kept.some((chat) => chat.id === earlier.id)) keeps.setEarlier(contactId, [earlier, ...kept])
  keeps.setPins(contactId, [])
  clearForNewChat(thread)
  // The demo has no session to let go of: the same pretend one carries on.
  if (model.isDemo) {
    thread.update()
    return
  }
  const closing = thread.release()
  thread.storedSessionId = null
  thread.lastSessionId = null
  thread.seqEpoch = null
  thread.seqKnown = false
  thread.lastSeq = 0
  thread.released = closing
  thread.update()
  const contact = model.contact(contactId)
  if (!contact) return
  // Opening without the old ID finds the Bot's chat by its name, which Hermes gave up with the archive.
  contact.chatId = undefined
  watchNewChat(model, contactId, thread)
  model.openThread(contact)
}

/** Clears what belonged to the earlier chat, as the Mac's `clearForNewChat`. */
function clearForNewChat(thread: ChatThread) {
  thread.backgroundResults = []
  thread.sideQuestions = []
  thread.backgroundTasks = []
  thread.goal = null
  thread.goalContinuations = []
  thread.usage = null
  thread.promptCache = null
  thread.botDeliveries = null
  thread.botDeliveriesChecked = new Set()
  thread.queue = thread.queue.filter((item) => item.isHeld)
  thread.elsewhereTurnStart = null
  thread.elsewherePrompt = null
  thread.unreadCount = 0
  thread.markedUnreadAt = null
  thread.returnPoint = null
  thread.unreadOnGateway = false
  thread.readOnGateway = null
  thread.lastViewed = Date.now()
  ;(thread as unknown as { newLines: NewLineKeeper }).newLines = new NewLineKeeper()
  thread.banner = null
  thread.historyOmitted = false
  thread.hasFullHistory = true
  thread.forcesFullOpen = false
  thread.state = new ThreadState()
  thread.transcriptLoad += 1
}

/**
 * The new chat's first attach. A Hermes whose archive doesn't free the name "Bot Chat" finds the old
 * chat again by title: it's the Bot's chat still, so it's no earlier chat, it's taken out of the
 * archive, and the chat says why nothing changed.
 */
function watchNewChat(model: GatewayModel, contactId: string, thread: ChatThread) {
  const stop = thread.subscribe(() => {
    const stored = thread.storedSessionId
    if (stored === null) return
    stop()
    const keeps = chatKeeps(model)
    if (!keeps.earlier(contactId).some((chat) => chat.id === stored)) return
    keeps.setEarlier(
      contactId,
      keeps.earlier(contactId).filter((chat) => chat.id !== stored)
    )
    thread.notice(freshChatWords.keptSameChat)
    const contact = model.contact(contactId)
    if (contact) void retire(model, stored, profileOf(contact), false).catch(() => undefined)
  })
}

/**
 * `session.updated` saying the chat on screen was archived: another device (or the official app)
 * started it over, or archived it. Either way Hermes has retired it, so this browser opens the Bot's
 * new chat too. `false` for any other update.
 */
export function retiredElsewhere(model: GatewayModel, thread: ChatThread, payload: unknown): boolean {
  const archived = field(payload, 'archived') ?? field(field(payload, 'result'), 'archived')
  const stored = thread.storedSessionId
  if (archived !== true || freshChats(model).isStarting(thread.contactId) || stored === null) return false
  startedOver(model, thread.contactId, thread, { id: stored, endedAt: Date.now(), startedAt: null, preview: thread.sidebar.line?.text ?? null })
  return true
}

/**
 * After a roster read. A chat attached to a stored chat the roster doesn't name may have started over
 * while this browser was away (closed, asleep, or offline past the replay window), attached again by
 * the ID the last roster gave. Hermes leaves a retired chat archived and untitled; a compressed
 * segment isn't archived, so it isn't mistaken for one. Each pair is looked up once.
 */
export function checkRetiredChats(model: GatewayModel) {
  const http = model.onlineLink ? model.http : null
  if (model.isDemo || !http) return
  const fresh = freshChats(model)
  for (const contact of model.contacts) {
    if (contact.kind !== 'agent') continue
    const thread = model.threads.get(contact.id)
    const stored = thread?.storedSessionId ?? null
    if (!thread || !thread.isAttached || fresh.isStarting(contact.id) || stored === null || stored === contact.chatId) continue
    const pair = `${stored}|${contact.chatId ?? ''}`
    if (fresh.checked.get(contact.id) === pair) continue
    fresh.checked.set(contact.id, pair)
    void http<unknown>(`/api/sessions/${encodeURIComponent(stored)}?profile=${encodeURIComponent(profileOf(contact))}`).then(
      (record) => {
        if (!isRetired(record) || thread.storedSessionId !== stored || fresh.isStarting(contact.id)) return
        startedOver(model, contact.id, thread, {
          id: stored,
          endedAt: seconds(field(record, 'ended_at')) ?? Date.now(),
          startedAt: seconds(field(record, 'started_at')),
          preview: thread.sidebar.line?.text ?? null
        })
      },
      (error) => {
        // A lost link asks again at the next roster read; the gateway's answer stands.
        if (!(error instanceof GatewayHTTPFailure)) fresh.checked.delete(contact.id)
      }
    )
  }
}

/**
 * The roster can still name a chat this browser just retired, read before the archive landed.
 * Opening it by that ID would attach the old chat again, so it's taken as no chat yet, or as the one
 * the chat now has open.
 */
export function forgetRetiredChatIds(model: GatewayModel) {
  const keeps = chatKeeps(model)
  for (const contact of model.contacts) {
    const chatId = contact.chatId
    if (chatId === undefined || !keeps.earlier(contact.id).some((chat) => chat.id === chatId)) continue
    const open = model.threads.get(contact.id)?.storedSessionId ?? null
    contact.chatId = open === chatId || open === null ? undefined : open
  }
}

/** Archived and without a title: a Bot Chat Hermes retired (`_retire_canonical_bot_chat_in_transaction`). */
export function isRetired(record: unknown): boolean {
  const archived = field(record, 'archived')
  const title = (str(field(record, 'title')) ?? '').trim()
  return (archived === true || archived === 1) && title === ''
}

function seconds(value: unknown): number | null {
  return typeof value === 'number' && value > 0 ? value * 1000 : null
}

// MARK: - The gateway

/**
 * Archives the stored chat, as the official Desktop's Archive does (`PATCH /api/sessions/{id}`):
 * Hermes then frees the name "Bot Chat", so the next open creates a new one. A write elsewhere can
 * move the revision in between; that one is tried once more.
 */
async function retire(model: GatewayModel, storedId: string, profile: string, archived = true): Promise<void> {
  const http = model.onlineLink ? model.http : null
  if (!http) throw new Error(errorWords.disconnected)
  const path = `/api/sessions/${encodeURIComponent(storedId)}`
  for (let attempt = 0; attempt < 2; attempt++) {
    const revision = await snapshot(http, path, profile)
    try {
      await http<unknown>(path, { method: 'PATCH', body: { archived, request_id: randomUuid(), expected_revision: revision, profile } })
      return
    } catch (error) {
      if (!(error instanceof GatewayHTTPFailure)) throw error
      if (error.status === 409 && error.says('revision_conflict') && attempt === 0) continue
      if ([400, 404, 405, 422].includes(error.status)) throw missingOrUnsupported(error)
      throw error
    }
  }
}

async function snapshot(http: GatewayHTTP, path: string, profile: string): Promise<number> {
  let answer: unknown
  try {
    answer = await http<unknown>(`${path}/mutation-snapshot?profile=${encodeURIComponent(profile)}`)
  } catch (error) {
    // A Hermes without the route answers 404 or 405 too; one with it says `not_found`.
    if (error instanceof GatewayHTTPFailure && [404, 405].includes(error.status)) throw missingOrUnsupported(error)
    throw error
  }
  const revision = field(answer, 'runtime_revision')
  if (typeof revision !== 'number') throw new Error(errorWords.invalidResponse)
  return revision
}

/** A 404 about the session itself, not the route: Hermes says `not_found` from the mutation, or "Session not found" from its reads. A missing route's 404 is FastAPI's "Not Found". */
function missingOrUnsupported(error: GatewayHTTPFailure): FreshChatError {
  const words = `${error.message} ${JSON.stringify(error.body ?? '')}`.toLowerCase()
  const missing = error.status === 404 && (words.includes('not_found') || words.includes('session not found'))
  return missing ? new FreshChatError('chatGone', freshChatWords.chatGone) : new FreshChatError('unsupported', freshChatWords.unsupported)
}

/** An earlier chat's newest messages, read without attaching to it. */
export async function readEarlierChat(model: GatewayModel, contact: Contact, earlier: EarlierChat): Promise<EarlierTranscript> {
  if (model.isDemo) return { items: demoEarlierChats.get(earlier.id) ?? [], isCut: false }
  const http = model.onlineLink ? model.http : null
  if (!http) throw new Error(errorWords.disconnected)
  const query = `profile=${encodeURIComponent(profileOf(contact))}&order=latest&limit=${earlierPageLimit}&inline_images=false`
  const page = await http<unknown>(`/api/sessions/${encodeURIComponent(earlier.id)}/messages?${query}`)
  const rows = field(page, 'messages')
  if (!Array.isArray(rows)) throw new Error(errorWords.invalidResponse)
  // The newest page; put in the order they were written, whichever way the gateway sent them.
  const history = rows
    .map((row, index) => ({ message: storedHistoryMessage(row), index }))
    .filter((entry): entry is { message: HistoryMessage; index: number } => entry.message !== null)
    .sort((a, b) => (a.message.timestamp ?? 0) - (b.message.timestamp ?? 0) || a.index - b.index)
    .map((entry) => entry.message)
  return { items: ThreadState.fromHistory(history, false).items, isCut: rows.length >= earlierPageLimit }
}

/** A stored row of `/api/sessions/{id}/messages`: the database's, so the text is `content` and a tool's name `tool_name`. */
function storedHistoryMessage(row: unknown): HistoryMessage | null {
  const role = str(field(row, 'role'))
  if (role === undefined || field(row, 'display_kind') === 'hidden') return null
  const message: HistoryMessage = { role, reactions: [] }
  const text = str(field(row, 'display_content')) ?? str(field(row, 'content'))
  if (text !== undefined) message.text = text
  const name = str(field(row, 'tool_name'))
  if (name !== undefined) message.name = name
  const toolCallId = str(field(row, 'tool_call_id'))
  if (toolCallId !== undefined) message.toolCallId = toolCallId
  const timestamp = field(row, 'timestamp')
  if (typeof timestamp === 'number') message.timestamp = timestamp
  const displayKind = str(field(row, 'display_kind'))
  if (displayKind !== undefined) message.displayKind = displayKind
  return message
}

/** The demo's earlier chats, by ID: what each chat showed when it started over. */
export const demoEarlierChats = new Map<string, readonly TranscriptItem[]>()

// Following other devices and the roster.
attachToGateways((model) => {
  const off = [
    model.events.on('event', (event) => {
      if ((event.type as string) !== 'session.updated' || !event.session_id) return
      const thread = [...model.threads.values()].find((item) => item.sessionId === event.session_id)
      if (thread) retiredElsewhere(model, thread, event.payload)
    }),
    model.events.on('rosterRead', () => {
      forgetRetiredChatIds(model)
      checkRetiredChats(model)
    })
  ]
  return () => {
    for (const stop of off) stop()
  }
})
