/**
 * Turns what the SwiftUI app kept (its files and its defaults) into what this one keeps: gateways with their
 * sign-ins, drafts, queued messages, pins and choices. The iPhone app runs it once, as it takes that app's
 * place (`Mobile/src/moving`). It only works on what it's given: nothing here opens a file.
 */
import { uuid } from '@/gateway/json'
import type { DraftQuote } from '@/model/drafts'
import type { AttachmentRef } from '@/model/chat/attachment'
import type { PinnedMessage } from '@/model/chat/pinnedMessage'
import type { QueuedMessage } from '@/model/chat/queuedMessage'

/** That app's files as text, and its defaults as a property list reads them. */
export interface OldFiles {
  /** `Drafts/<name>`, by name. */
  drafts: Record<string, string>
  /** The `gateways` default is data, JSON inside; the rest are plain values. */
  defaults: Record<string, unknown>
  /** Each gateway's `TokenSet` as JSON, by its address, where they can be read. */
  signIns?: Record<string, string>
  /** What Hermes Mobile knows the phone by on each gateway, as JSON, by its address. */
  phones?: Record<string, string>
}

/** A sign-in as this client's server keeps it (`Tokens` in server/savedState.ts, which a page can't import). */
export interface MovedSignIn {
  accessToken: string
  refreshToken: string
  expiresAt: number
  provider: string
  userId: string
}

export interface MovedGateway {
  id: string
  name: string
  address: string
  cloud?: { home: string; machine: string; account: string }
  tokens?: MovedSignIn
}

export interface Moved {
  /** Signed out, but where `signIns` had them. */
  gateways: MovedGateway[]
  /** By gateway ID: `{id, token}`. */
  phones: Record<string, { id: string; token: string }>
  /** For localStorage, without the page's prefix. */
  kept: Record<string, string>
  counts: { gateways: number; drafts: number; quotes: number; unsent: number; pins: number; snoozes: number; signIns: number; settings: number }
  /** What has no place here, in the app's own words: never what was in it. */
  left: string[]
}

/** `Date`'s own coding counts seconds from 2001. */
const from2001 = 978_307_200

/** The name `GatewayAddress.fileName` gives a gateway's file. */
export async function draftsFile(address: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(address)))
  return `${[...digest.slice(0, 12)].map((byte) => byte.toString(16).padStart(2, '0')).join('')}.json`
}

type Fields = Record<string, unknown>
const fields = (value: unknown): Fields => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Fields) : {})
const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

function parsed(json: unknown): unknown {
  try {
    return typeof json === 'string' ? JSON.parse(json) : null
  } catch {
    return null
  }
}

/** Lists by chat, with each entry read by `read`; what it can't read is left out. */
function lists<T>(value: unknown, read: (entry: Fields) => T | null): Record<string, T[]> {
  return Object.fromEntries(
    Object.entries(fields(value)).flatMap(([id, list]) => {
      const kept = (Array.isArray(list) ? list : []).map((entry) => read(fields(entry))).filter((entry): entry is Awaited<T> => entry !== null)
      return kept.length > 0 ? [[id, kept]] : []
    })
  )
}
const count = (byChat: Record<string, unknown[]>) => Object.values(byChat).reduce((sum, list) => sum + list.length, 0)

function quote(entry: Fields): DraftQuote | null {
  const author = text(entry.author)
  if (author === null) return null
  return { author, excerpt: text(entry.excerpt) ?? '', mention: text(entry.mention), lines: Array.isArray(entry.lines) ? entry.lines.filter((line): line is string => typeof line === 'string') : [], note: text(entry.note) ?? '' }
}

function unsent(entry: Fields): QueuedMessage | null {
  const { id, outbox } = entry
  if (typeof id !== 'string' || typeof entry.text !== 'string' || (outbox !== 'waiting' && outbox !== 'sending' && outbox !== 'failed')) return null
  const files = (Array.isArray(entry.uploaded) ? entry.uploaded : []).map(fields).flatMap((file): AttachmentRef[] => (typeof file.path === 'string' && (file.kind === 'image' || file.kind === 'file') ? [{ kind: file.kind, path: file.path }] : []))
  return {
    id,
    text: entry.text,
    isHeld: false,
    // Sent, maybe, just before you moved: waiting, it goes under the same ID, and the gateway takes an ID once.
    outbox: outbox === 'sending' ? 'waiting' : outbox,
    ...(files.length > 0 && { files }),
    ...(text(entry.failure) && { failure: text(entry.failure)! }),
    ...(entry.widget === true && { isFromWidget: true })
  }
}

function pin(entry: Fields): PinnedMessage | null {
  const key = text(entry.key)
  if (key === null) return null
  return { rowId: typeof entry.rowID === 'number' ? entry.rowID : null, date: typeof entry.date === 'number' ? Math.round((entry.date + from2001) * 1000) : null, key, author: text(entry.author) ?? '', excerpt: text(entry.excerpt) ?? '' }
}

function signIn(json: unknown): MovedSignIn | null {
  const saved = fields(parsed(json))
  const [accessToken, refreshToken] = [text(saved.accessToken), text(saved.refreshToken)]
  if (accessToken === null || refreshToken === null || typeof saved.expiresAt !== 'number') return null
  return { accessToken, refreshToken, expiresAt: Math.round(saved.expiresAt + from2001), provider: text(saved.provider) ?? '', userId: text(saved.userID) ?? '' }
}

const times = (value: unknown) => Object.fromEntries(Object.entries(fields(value)).flatMap(([id, at]) => (typeof at === 'number' ? [[id, Math.round((at + from2001) * 1000)]] : [])))

/** Defaults both keep under one name, on or off. */
const switches = ['advancedView', 'showRoutineResults', 'commandReturnToSend', 'messageNotifications', 'needsYouNotifications', 'taskNotifications', 'notificationSound', 'notificationPreviews', 'sidebarUnreadOnly', 'pushToTalkReadsReply', 'showsTerminal']
/** …and in words or numbers. */
const values = ['appearance', 'exportFormat', 'routinesMode', 'terminalTab', 'terminalHeight', 'chatTextSize', 'callEngine', 'callVoice', 'callSpeed', 'callLanguage']
const holdKeys: Record<string, string | null> = { rightOption: 'AltRight', rightCommand: 'MetaRight', rightControl: 'ControlRight', fn: null }
/** What a gateway remembers for when you come back, and where this client keeps it. */
const remembered: Record<string, (gateway: string) => string> = { selectedContact: (id) => `lastChat.${id}`, pushToTalkRecipient: (id) => `pushToTalkRecipient.${id}` }

function moveSettings(defaults: Record<string, unknown>, kept: Record<string, string>): number {
  let moved = 0
  const put = (key: string, value: string) => {
    kept[key] = value
    moved++
  }
  for (const key of switches) if (typeof defaults[key] === 'boolean') put(key, defaults[key] ? '1' : '0')
  for (const key of values) {
    const value = defaults[key]
    // `system` is what no choice means here.
    if ((typeof value === 'string' && value !== '' && value !== 'system') || typeof value === 'number') put(key, String(value))
  }
  const hold = text(defaults.pushToTalkKey)
  if (hold !== null && hold in holdKeys) {
    if (holdKeys[hold]) put('pushToTalkKey', holdKeys[hold])
    // The key in other apps, which can be Fn too (features/desk/talkKeys.ts).
    kept.desktopTalkKey = hold
  }
  // Under other names here, and only when it isn't the usual.
  if (defaults.builtInTailscale === true) put('tailscale', 'on')
  if (defaults.dictationEngine === 'gateway') put('dictation', 'gateway')
  if (defaults['crashReports.keep'] === false) put('crash.keep', 'no')
  return moved
}

export async function moveOver({ drafts, defaults, signIns = {}, phones = {} }: OldFiles): Promise<Moved> {
  const kept: Record<string, string> = {}
  const left: string[] = []
  const counts = { gateways: 0, drafts: 0, quotes: 0, unsent: 0, pins: 0, snoozes: 0, signIns: 0, settings: moveSettings(defaults, kept) }
  // From before there could be two: the one address is all there is, and gets its ID here.
  const only = text(defaults.gatewayAddress)
  const saved = parsed(defaults.gateways) ?? (only === null ? null : [{ id: uuid(), address: { baseURL: only } }])
  const gateways: MovedGateway[] = []
  const known: Moved['phones'] = {}
  for (const raw of (Array.isArray(saved) ? saved : []).map(fields)) {
    const id = text(raw.id)
    const address = text(fields(raw.address).baseURL)
    if (id === null || address === null) {
      left.push('A gateway whose entry couldn’t be read')
      continue
    }
    const url = new URL(address)
    if (url.pathname !== '/' && url.pathname !== '') {
      left.push('A gateway with a path in its address: this client takes only a host and port')
      continue
    }
    const tokens = signIn(signIns[address])
    if (tokens) counts.signIns++
    else if (signIns[address] !== undefined) left.push('A sign-in that couldn’t be read: sign in to that gateway once')
    const cloud = fields(raw.cloud)
    const { home, machine, account } = cloud
    gateways.push({
      id,
      name: text(raw.name) ?? url.host,
      address: url.origin,
      ...(typeof home === 'string' && typeof machine === 'string' && typeof account === 'string' && { cloud: { home, machine, account } }),
      ...(tokens && { tokens })
    })
    if (raw.notifies === false) kept[`notifies.${id}`] = '0'
    const inUse = defaults.gatewayAddress === address
    if (inUse) kept.activeGateway = id
    for (const [key, place] of Object.entries(remembered)) {
      // The one in use keeps its choices as plain defaults; the others with themselves.
      const value = text(inUse ? defaults[key] : fields(raw.remembered)[key])
      if (value !== null) kept[place(id)] = value
    }

    const snoozes = fields(parsed(defaults[`chatSnoozes-${address}`]))
    const until = times(snoozes.until)
    counts.snoozes += Object.keys(until).length
    if (Object.keys(until).length > 0) kept[`chatSnoozes.${id}`] = JSON.stringify({ until, returned: times(snoozes.returned) })

    // What each Bot may use on the phone, by profile, and who the phone is to that gateway.
    const allowed = parsed(defaults[`phoneAccess-${address}`])
    if (allowed !== null) kept[`phoneAccess.${id}`] = JSON.stringify(allowed)
    const phone = fields(parsed(phones[address]))
    if (typeof phone.id === 'string' && typeof phone.token === 'string') known[id] = { id: phone.id, token: phone.token }

    const file = drafts[await draftsFile(address)]
    if (file === undefined) continue
    const read = parsed(file)
    if (read === null) {
      left.push('A gateway’s drafts and unsent messages, whose file couldn’t be read')
      continue
    }
    const whole = fields(read)
    // Files from before quotes were kept hold the texts alone.
    const older = !('texts' in whole)
    const texts = Object.fromEntries(Object.entries(fields(older ? whole : whole.texts)).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim() !== ''))
    const quotes = older ? {} : lists(whole.quotes, quote)
    const outbox = older ? {} : lists(whole.outbox, unsent)
    const pins = older ? {} : lists(whole.pins, pin)
    counts.drafts += Object.keys(texts).length
    counts.quotes += count(quotes)
    counts.unsent += count(outbox)
    counts.pins += count(pins)
    if (Object.keys(texts).length + count(quotes) + count(outbox) > 0) kept[`drafts.${id}`] = JSON.stringify({ texts, quotes, ...(count(outbox) > 0 && { outbox }) })
    if (count(pins) > 0) kept[`pins.${id}`] = JSON.stringify(pins)
  }
  counts.gateways = gateways.length
  return { gateways, phones: known, kept, counts, left }
}
