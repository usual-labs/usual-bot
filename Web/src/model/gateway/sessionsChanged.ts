/**
 * What a `sessions.changed` makes the page read again, and where each open chat left off for the next
 * link's `client.hello`.
 */
import type { ReplayCursor } from '@/gateway/hello'
import { bool, field, rows, str } from '@/gateway/json'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** One profile's part of a change. */
interface ProfileChange {
  /** Chats changed or deleted. */
  sessionIds: Set<string>
  /** Chats were made, deleted or moved, or which ones changed isn't known. */
  reshaped: boolean
}

/** What to read again. */
export interface SessionsReads {
  /** Bot Chats whose read time may have moved, by contact ID. */
  chats: Set<string>
  /** The roster, which shows each Bot Chat's newest message. */
  roster: boolean
  /** Profiles whose Inbox may have moved: it lists a Bot's other chats, routines' results (`inbox.ts`). */
  inboxProfiles: Set<string>
}

/**
 * What a `sessions.changed` names, by profile. Hermes 1.0 names each profile that moved and the
 * chats in it (`changes`); before 1.0 it sends `{}`, and 1.0 says `full_refresh` when it can't tell
 * which chats moved. Both of those mean anything may have changed: `null`.
 */
export function sessionsChange(payload: unknown): Map<string, ProfileChange> | null {
  const changes = rows(field(payload, 'changes'))
  if (bool(field(payload, 'full_refresh')) === true || changes.length === 0) return null
  const profiles = new Map<string, ProfileChange>()
  for (const change of changes) {
    const name = str(field(change, 'profile'))
    if (name === undefined) return null
    const profile = profiles.get(name) ?? { sessionIds: new Set<string>(), reshaped: false }
    for (const id of [...rows(field(change, 'session_ids')), ...rows(field(change, 'deleted_ids'))]) {
      if (typeof id === 'string') profile.sessionIds.add(id)
    }
    profile.reshaped ||= bool(field(change, 'full_refresh')) === true || bool(field(change, 'tree_changed')) === true
    profiles.set(name, profile)
  }
  return profiles
}

/** What `payload` means for `bots`; `null` when anything may have changed. */
export function sessionsReads(payload: unknown, bots: Contact[]): SessionsReads | null {
  const profiles = sessionsChange(payload)
  if (!profiles) return null
  const reads: SessionsReads = { chats: new Set(), roster: false, inboxProfiles: new Set() }
  for (const [name, change] of profiles) {
    const mine = bots.filter((bot) => profileOf(bot) === name)
    const chatIds = new Set(mine.flatMap((bot) => (bot.chatId === undefined ? [] : [bot.chatId])))
    // Chats made or deleted, or a Bot whose Bot Chat this page doesn't know yet.
    if (change.reshaped || chatIds.size === 0) {
      for (const bot of mine) reads.chats.add(bot.id)
      reads.roster = true
      reads.inboxProfiles.add(name)
      continue
    }
    const changedChats = [...change.sessionIds].filter((id) => chatIds.has(id))
    for (const bot of mine) if (bot.chatId !== undefined && changedChats.includes(bot.chatId)) reads.chats.add(bot.id)
    reads.roster ||= changedChats.length > 0
    if ([...change.sessionIds].some((id) => !chatIds.has(id))) reads.inboxProfiles.add(name)
  }
  return reads
}

/**
 * A chat changed elsewhere, perhaps read there. Where Hermes names the chats, only what shows them is
 * read again (`sessionsReads`); otherwise everything, as before Hermes 1.0.
 */
export function sessionsChanged(model: GatewayModel, payload: unknown) {
  const bots = [...model.contacts, ...model.hiddenBots].filter((contact) => contact.kind === 'agent')
  const changes = sessionsChange(payload)
  for (const bot of bots) {
    const change = changes?.get(profileOf(bot))
    const others = [...(change?.sessionIds ?? [])].filter((id) => id !== bot.chatId)
    // One of its side chats, perhaps.
    if (others.length > 0) model.sideChats.changedElsewhere(bot.id, others)
  }
  const reads = sessionsReads(payload, bots)
  if (!reads) {
    model.readSync.somethingChanged()
    model.readRosterSoon()
    return
  }
  if (reads.chats.size > 0) model.readSync.somethingChanged(reads.chats)
  if (reads.roster) model.readRosterSoon()
}

/** Where each open chat left off, the one on screen first, for the next link's `client.hello`. */
export function replayCursors(model: GatewayModel): ReplayCursor[] {
  const visible = model.visibleContactId === null ? null : (model.threads.get(model.visibleContactId)?.replayCursor ?? null)
  const others = [...model.threads, ...model.sideChats.threads].flatMap(([id, thread]) => {
    const cursor = id === model.visibleContactId ? null : thread.replayCursor
    return cursor ? [cursor] : []
  })
  return visible ? [visible, ...others] : others
}
