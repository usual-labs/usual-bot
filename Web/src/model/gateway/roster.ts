/**
 * Port of HermesKit/Stores/AppModel.swift's `stayConnected` roster loop and `refreshRoster`,
 * AppModel+Link.swift's `waitForRosterRead`, AppModel+Bots.swift's "Following the gateway"
 * (`followProfileChanges`, `heir`, `moveAgent`, `forgetAgent`) and AppModel+Rooms.swift's
 * `refreshRooms`: reading the roster and the room list into a `GatewayModel`.
 */
import { errorWords, isTimeout } from '@/gateway/errors'
import type { RPC } from '@/gateway/rpc'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { contactFromProfile, isHiddenRow, parseProfileList, type ProfileRow } from '@/model/roster/profileRow'
import { contactFromRoom, parseRoomSummary, roomContactId, type RoomSummary } from '@/model/rooms/room'
import { applyRoomCalls, readRoomCalls } from '@/model/rooms/roomCalls'
import type { RoomThread } from '@/model/rooms/RoomThread'

/** How long a roster read may take before it's skipped (the link stays: a slow gateway isn't a dead one). */
export const rosterTimeoutMs = 30_000
/**
 * How often the roster is read with nothing to watch. Each read is a large reply on a socket whose
 * calls the gateway takes in turn, so on a slow network it holds up the chat behind it. A change
 * elsewhere (`sessions.changed`) brings the next read forward.
 */
export const rosterIntervalMs = 30_000
/** How often it's read while rooms need it (`rosterWatchesRooms`): rooms learn of new messages only from it. */
export const busyRosterIntervalMs = 5_000

/** When the roster is next due. */
export class RosterClock {
  private wake: (() => void) | null = null
  private lastRead = 0

  noteRead() {
    this.lastRead = Date.now()
  }

  /**
   * Waits `rosterIntervalMs`, or `busyRosterIntervalMs` while `busy`. `soon` cuts the wait short,
   * though never to less than `busyRosterIntervalMs` after the last read, unless the link the wait
   * was for is gone (`stillDue`).
   */
  async wait(busy: boolean, stillDue: () => boolean) {
    await new Promise<void>((resolve) => {
      const wake = () => {
        clearTimeout(timer)
        // A loop that was replaced may wake after the next one set its own wait.
        if (this.wake === wake) this.wake = null
        resolve()
      }
      const timer = setTimeout(wake, busy ? busyRosterIntervalMs : rosterIntervalMs)
      this.wake = wake
    })
    const since = Date.now() - this.lastRead
    if (since < busyRosterIntervalMs && stillDue()) await new Promise((resolve) => setTimeout(resolve, busyRosterIntervalMs - since))
  }

  soon() {
    this.wake?.()
  }
}

/** Reads the roster now and then while the link `connection` is up, as the Mac's `stayConnected` does. */
export async function readRosterWhileOnline(model: GatewayModel, connection: number) {
  let first = true
  // An answer goes first, unless it's to a Bot only this can tell us of.
  if (model.answering && model.contact(model.answering.id)) await model.answering.done
  while (model.connection === connection) {
    const link = model.onlineLink
    if (!link) return
    try {
      await refreshRosterKeepingLink(model, link)
      model.rosterProblem = null
    } catch (error) {
      if (model.connection !== connection) return
      // The Mac drops its link here. The relay's link is fine, so it stays, and the next read tries again.
      model.rosterProblem = error instanceof Error ? error.message : errorWords.invalidResponse
      console.warn('[usual-bot] Couldn’t read the roster', error)
      model.notify()
    }
    if (model.connection !== connection) return
    model.rosterClock.noteRead()
    model.attachChats()
    // Chats may have been read elsewhere while the link was down; after that, a chat that turns
    // unread is looked at on the next read.
    if (first) model.readSync.somethingChanged()
    else model.readSync.look()
    first = false
    model.store.saveSoon()
    model.reportActivity()
    model.events.emit('rosterRead', undefined)
    await model.rosterClock.wait(model.rosterWatchesRooms, () => model.connection === connection)
  }
}

/**
 * Reads the roster, and skips a read that timed out while the link is still open: a slow gateway
 * answering other requests first isn't a dead link, and dropping it would open every chat again.
 * A silent link closes itself (the client's heartbeat).
 */
export async function refreshRosterKeepingLink(model: GatewayModel, rpc: RPC & { isOnline: boolean }) {
  try {
    await refreshRoster(model, rpc)
  } catch (error) {
    if (!isTimeout(error) || !rpc.isOnline) throw error
    console.info('[usual-bot] The roster read timed out; keeping the link')
  }
}

export async function refreshRoster(model: GatewayModel, rpc: RPC) {
  const result = await rpc.request<unknown>('profiles.list', { include_sessions: true }, rosterTimeoutMs)
  const rows = parseProfileList(result)
  if (!rows) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
  followProfileChanges(model, rows)
  const all = model.rosterHolds.apply(rows.map(contactFromProfile))
  const hidden = model.rosterHolds.hidden(all, new Set(rows.filter(isHiddenRow).map((row) => row.name)))
  // Each picture is a request on the gateway's one-at-a-time lane: they wait for the chat you're
  // waiting on, and the next roster read sends them. The offline copy shows the old ones.
  if (!model.awaitedChatIsBusy) model.pictures.refresh(all, rpc, model.connection)
  const agents = all.filter((contact) => !hidden.has(contact.id))
  const rooms = (await refreshRooms(model, rpc)) ?? model.contacts.filter((contact) => contact.kind !== 'agent')
  model.adoptRoster(agents, all.filter((contact) => hidden.has(contact.id)), rooms)
}

/**
 * Before a roster read replaces the contacts: moves what this app keeps about a Bot renamed on the
 * gateway (Hermes lists its old names in `previous_names`) to its new ID, and forgets what it kept
 * about a Bot that's gone.
 */
export function followProfileChanges(model: GatewayModel, rows: ProfileRow[]) {
  const listed = new Set(rows.map((row) => row.name))
  // An old ID a Bot made since has taken stands for that Bot again.
  for (const id of listed) model.renamedAgents.delete(id)
  // A Bot just made here may not be listed yet.
  const added = model.rosterHolds.added
  const known = new Set([...model.contacts.filter((contact) => contact.kind === 'agent').map((contact) => contact.id), ...model.threads.keys()])
  const gone = [...known].filter((id) => !added.has(id) && !listed.has(id))
  const moved = new Set<string>()
  for (const old of gone) {
    const next = heir(model, old, rows)
    if (next === null) continue
    model.moveAgent(old, next)
    moved.add(old)
  }
  for (const id of gone) if (!moved.has(id)) model.forgetAgent(id)
}

/**
 * The Bot now under `old`'s profile. Hermes never forgets an old ID, so after a new Bot takes one
 * and is renamed in turn, two Bots list it: the one holding `old`'s chat is it, or the one with its
 * name. Moving a chat to the wrong Bot is worse than forgetting it, so a tie is `null`.
 */
function heir(model: GatewayModel, old: string, rows: ProfileRow[]): string | null {
  const claims = rows.filter((row) => row.name !== old && row.previousNames.includes(old))
  if (claims.length <= 1) return claims[0]?.name ?? null
  const contact: Contact | undefined = model.contacts.find((item) => item.id === old)
  const chat = contact?.chatId
  if (chat) {
    const holding = claims.filter((row) => row.canonicalSession?.id === chat || row.canonicalSession?.resolvedId === chat)
    if (holding.length === 1) return holding[0].name
  }
  const named = claims.filter((row) => contactFromProfile(row).name === contact?.name)
  return named.length === 1 ? named[0].name : null
}

/**
 * Lists the gateway's rooms and catches up any that have new events. Returns `null` when the
 * gateway couldn't list them, or a room was edited while it did, so the sidebar keeps the rooms it has.
 */
export async function refreshRooms(model: GatewayModel, rpc: RPC): Promise<Contact[] | null> {
  const edits = model.roomEdits
  let result: { rooms?: unknown }
  try {
    result = await rpc.request<{ rooms?: unknown }>('groups.list', { limit: 200 })
  } catch {
    return null
  }
  if (!Array.isArray(result?.rooms) || edits !== model.roomEdits) return null
  const summaries = result.rooms.map(parseRoomSummary).filter((summary) => summary !== null)
  const calls = summaries.length === 0 ? null : await readRoomCalls(rpc)
  if (edits !== model.roomEdits) return null
  const listed = new Map<string, RoomThread>()
  for (const summary of summaries) {
    const room = roomThread(model, summary)
    if (calls) applyRoomCalls(calls, room)
    listed.set(room.contactId, room)
    // A room asking for approval writes no event, so one at work is read until it's done.
    if (summary.latestSeq > room.cursor || room.phase !== 'ready' || room.activity !== 'idle') void room.sync()
  }
  // A room deleted elsewhere takes its draft with it.
  for (const contact of model.contacts) if (contact.kind === 'room' && !listed.has(contact.id)) model.drafts.forget(contact.id)
  for (const [id, room] of model.rooms) if (listed.get(id) !== room) room.dispose()
  model.rooms.clear()
  for (const [id, room] of listed) model.rooms.set(id, room)
  return summaries.map(contactFromRoom)
}

/** The room behind a `groups.list` row, kept across reads so its transcript stays loaded. */
function roomThread(model: GatewayModel, summary: RoomSummary): RoomThread {
  const id = roomContactId(summary.id)
  const room = model.rooms.get(id) ?? model.makeRoomThread(summary)
  room.update(summary)
  room.isVisible = model.isShown(id)
  return room
}

/**
 * What this page keeps about a Bot under `old` goes under `next`. Its open chat closes and opens
 * again under the new ID, keeping what it showed.
 */
export function moveAgent(model: GatewayModel, old: string, next: string) {
  model.renamedAgents.set(old, next)
  const thread = model.threads.get(old)
  if (thread) {
    model.threads.delete(old)
    void thread.release()
    if (!model.threads.has(next) && thread.phase === 'ready') model.threads.set(next, model.makeChat(next, thread.cacheEntry()))
  }
  model.pictures.move(old, next)
  model.sections.renameAgent(old, next)
  model.drafts.move(old, next)
  model.contacts = model.contacts.map((contact) =>
    contact.id === old ? { ...contact, id: next, details: contact.details ? { ...contact.details, profile: next } : undefined } : contact
  )
  model.events.emit('agentMoved', { from: old, to: next })
  model.events.emit('alertsCleared', old)
  if (model.visibleContactId === old) model.requestedContactId = next
  model.sidebarChanged()
}

/** Forgets a Bot that's gone: its chat, picture, draft, unsaved section move and alerts. The offline copy follows at the next save. */
export function forgetAgent(model: GatewayModel, id: string) {
  const thread = model.threads.get(id)
  if (thread) {
    model.threads.delete(id)
    void thread.release()
  }
  model.pictures.forget(id)
  model.sections.forget(id)
  model.drafts.forget(id)
  model.events.emit('agentForgotten', id)
  model.events.emit('alertsCleared', id)
  if (model.visibleContactId === id) model.setVisibleContact(null)
  model.sidebarChanged()
}
