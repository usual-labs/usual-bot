/**
 * How an artifact shows around a chat, for both apps: whose it is, what its card says now, what its menu can
 * switch, and the lines a routine's updates leave between messages.
 */
import { type Artifact, type ArtifactIcon, nameFromId } from '@/model/artifacts/artifact'
import { shownArtifacts } from '@/model/artifacts/artifactDirective'
import type { BotArtifacts } from '@/model/artifacts/BotArtifacts'
import type { ArtifactChoice } from '@/model/artifacts/source'
import { artifactWords, cardWords, pageWords } from '@/model/artifacts/words'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

// MARK: - Whose it is

export interface ArtifactOwner {
  profile: string
  name: string
  /** `null` for a Bot this gateway no longer has. */
  bot: Contact | null
  /** It's the Bot this chat is with, so the chat can be asked about it. In a room it's one member of several. */
  isChats: boolean
}

/** The Bot whose artifact a tab or card of `contact`'s chat shows. `profile`: a room member's. */
export function ownerIn(gateway: GatewayModel, contact: Contact, profile?: string): ArtifactOwner {
  if (profile === undefined || (contact.kind === 'agent' && profileOf(contact) === profile)) return { profile: profileOf(contact), name: contact.name, bot: contact, isChats: contact.kind === 'agent' }
  const bot = [...gateway.contacts, ...gateway.hiddenBots].find((each) => each.kind === 'agent' && profileOf(each) === profile) ?? null
  return { profile, name: bot?.name ?? profile, bot, isChats: false }
}

/** How a message in a room starts to reach that member alone; `''` for one that isn't in it. */
export function mentionIn(gateway: GatewayModel, room: Contact, profile: string): string {
  const member = room.kind === 'room' ? gateway.room(room.id)?.state.members.find((each) => each.profile === profile) : undefined
  return member ? `@${member.handle} ` : ''
}

// MARK: - Its card

export type ArtifactCardState =
  | { kind: 'shown'; name: string; icon: ArtifactIcon; detail: string; mark: 'opens' | 'busy' | 'broken' }
  | { kind: 'deleted'; words: string }

export interface CardPlace {
  /** The message's date (ms); `null` when that isn't known. */
  date: number | null
  owner: string
  isRoom?: boolean
  /** The running turn is writing it. */
  isBusy?: boolean
}

/**
 * What the card of `made` says now, which may not be what the message named: it's called what it's called today.
 * `null` for one that isn't there and never was: its Bot named one it didn't make.
 */
export function cardOf(bot: BotArtifacts, made: { id: string; name?: string; icon?: ArtifactIcon }, { date, owner, isRoom = false, isBusy = false }: CardPlace, now?: number): ArtifactCardState | null {
  const known = bot.get(made.id)
  const name = known?.name ?? made.name ?? nameFromId(made.id)
  const icon = known?.icon ?? made.icon ?? 'page'
  if (isBusy) return { kind: 'shown', name, icon, detail: known ? cardWords.changing(owner) : cardWords.making(owner), mark: 'busy' }
  if (known) {
    if (bot.brokenBy(known.id)) return bot.isAskedToFix(known.id) ? { kind: 'shown', name, icon, detail: cardWords.asked(owner), mark: 'opens' } : { kind: 'shown', name, icon, detail: artifactWords.brokenDetail, mark: 'broken' }
    return { kind: 'shown', name, icon, detail: isRoom ? cardWords.inRoom(owner) : cardWords.detail(known, now), mark: 'opens' }
  }
  const gone = bot.deleted.get(made.id)
  if (gone !== undefined) return { kind: 'deleted', words: cardWords.deleted(gone) }
  // Not in a list from after the message.
  if (bot.phase === 'ready' && bot.readAt !== null && date !== null && bot.readAt > date) return null
  return { kind: 'shown', name, icon, detail: isRoom ? cardWords.inRoom(owner) : cardWords.plain, mark: 'opens' }
}

// MARK: - Its menu

export interface ArtifactSwitch {
  key: string
  label: string
  detail?: string
  isOn: boolean
  /** What pressing it sends. */
  choice: ArtifactChoice
}

/** Whether its Bot hears about your changes. Offered with Settings › Labs on, and wherever it's on already, to turn it off. */
export function wakeSwitch(bot: BotArtifacts, artifact: Artifact, owner: string, isOffered: boolean): ArtifactSwitch | null {
  if (!artifact.wakesBot && !(isOffered && bot.canWake)) return null
  return { key: 'wake', label: pageWords.wake(owner), detail: artifactWords.wakeNote, isOn: artifact.wakesBot, choice: { wake: !artifact.wakesBot } }
}

/** The sites you answered about, each to take back. */
export function siteSwitches(artifact: Artifact): ArtifactSwitch[] {
  return artifact.sites
    .filter(({ state }) => state !== 'asked')
    .map(({ host, state }) => ({ key: host, label: host, isOn: state === 'allowed', choice: { site: { host, allowed: state !== 'allowed' } } }))
}

// MARK: - A room's

/** The artifacts a room's members showed there, the newest first. `profileOf`: a member's, by its ID in the room. */
export function roomArtifacts(items: readonly TranscriptItem[], profileOf: (member: string) => string | null): Array<{ profile: string; id: string }> {
  const seen = new Set<string>()
  return [...items].reverse().flatMap(({ content }) => {
    if (content.kind !== 'member') return []
    const ids = shownArtifacts(content.text)
    const profile = ids.length > 0 ? profileOf(content.id) : null
    if (profile === null) return []
    return ids.flatMap((id) => {
      const key = `${profile}/${id}`
      if (seen.has(key)) return []
      seen.add(key)
      return [{ profile, id }]
    })
  })
}

// MARK: - What routines did to it

/** One grey line in the chat: "Morning check updated Launch board". */
export interface RunLine {
  /** The artifact's, and the run's time (ms). */
  id: string
  at: number
  routine: string
  name: string
  icon: ArtifactIcon
}

/** The routine posted in the chat too, so its line there says enough. */
const besideMs = 2 * 60_000

/**
 * The lines a Bot's routines leave, by the index of the message each follows: between two messages one for each
 * artifact, for its newest run. `isShown`: the item has a row, for a line to follow.
 */
export function runLines(items: readonly TranscriptItem[], artifacts: readonly Artifact[], isShown: (item: TranscriptItem, index: number) => boolean): ReadonlyMap<number, RunLine[]> {
  if (items.length === 0 || artifacts.every(({ runs }) => runs.length === 0)) return noLines
  const lines = new Map<number, RunLine[]>()
  const shown = items.flatMap((item, index) => (isShown(item, index) ? [{ item, index }] : []))
  const posts = shown.flatMap(({ item: { content, date } }) => (content.kind === 'routine' && date !== null ? [{ name: content.name, date }] : []))
  for (const { id, name, icon, runs } of artifacts) {
    for (const run of runs) {
      const after = shown.findLast(({ item }) => item.date !== null && item.date <= run.at)
      if (!after || posts.some((post) => post.name === run.name && Math.abs(post.date - run.at) < besideMs)) continue
      const others = (lines.get(after.index) ?? []).filter((line) => line.id !== id)
      lines.set(after.index, [...others, { id, at: run.at, routine: run.name, name, icon }].sort((left, right) => left.at - right.at))
    }
  }
  return lines
}

const noLines: ReadonlyMap<number, RunLine[]> = new Map()
