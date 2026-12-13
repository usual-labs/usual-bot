/**
 * Port of HermesKit/Messaging/MessagingPlatform.swift and MessagingCatalog.swift: a messaging app
 * Hermes knows (Telegram, Discord, WhatsApp…) as `GET /api/messaging/platforms` reports it for the
 * main Bot's profile, someone waiting for your OK there, someone allowed, what connecting one came
 * to, and an app Hermes 1.0 can add from its plugin catalog.
 */
import { field, isObject, nonBlank, rows, str } from '@/gateway/json'

export interface MessagingPlatform {
  /** Hermes's name for it, such as `telegram`. */
  id: string
  name: string
  description: string | null
  /** The saved setup turns it on. */
  enabled: boolean
  /** Its credentials are saved. */
  configured: boolean
  /** Hermes's messaging side is running. */
  gatewayRunning: boolean
  /** Hermes's own word for it: `connected`, `disabled`, `not_configured`, `pending_restart`, `gateway_stopped`, `startup_failed`, or an adapter's state such as `retrying` or `fatal`. */
  state: string | null
  errorMessage: string | null
}

/** What the page shows beside its name: on its way (connecting, reconnecting, waiting for a restart) or not working, each with a line. */
export type PlatformStatus = { kind: 'connected' } | { kind: 'off' } | { kind: 'starting'; detail: string } | { kind: 'failing'; detail: string }

/** Hermes's error text can run to several lines; the page shows the first. */
export function firstLine(text: string | null | undefined): string | null {
  const line = text?.split(/\r?\n/)[0]?.trim()
  return line ? line : null
}

export function platformStatus(platform: MessagingPlatform): PlatformStatus {
  switch (platform.state) {
    case 'connected':
    case 'shared':
      return { kind: 'connected' }
    case 'disabled':
      return { kind: 'off' }
    case 'not_configured':
      return { kind: 'failing', detail: 'Setup isn’t finished.' }
    case 'pending_restart':
      return { kind: 'starting', detail: 'Starts when Hermes restarts.' }
    case 'connecting':
      return { kind: 'starting', detail: 'Connecting…' }
    case 'retrying':
      return { kind: 'starting', detail: 'Reconnecting…' }
    case 'gateway_stopped':
      return { kind: 'failing', detail: 'Hermes’s messaging isn’t running.' }
  }
  const reason = firstLine(platform.errorMessage)
  if (reason) return { kind: 'failing', detail: reason }
  if (!platform.enabled) return { kind: 'off' }
  return { kind: 'failing', detail: 'Not connected.' }
}

/** Set up at all: on, or switched off with its credentials kept. */
export function isSetUp(platform: MessagingPlatform): boolean {
  return platform.enabled || platform.configured
}

/**
 * Hermes has said how a start went: up, off, or failed with a reason. Until its adapter reports, a
 * running Hermes lists it with no state, `pending_restart` or `connecting`.
 */
export function hasSettled(platform: MessagingPlatform): boolean {
  if (firstLine(platform.errorMessage)) return true
  return !(platform.state === null || platform.state === 'pending_restart' || platform.state === 'connecting' || platform.state === 'retrying')
}

/** A row of `platforms`; null for one without an ID. Throws nothing: a changed shape drops the row. */
export function parsePlatform(row: unknown): MessagingPlatform | null {
  const id = str(field(row, 'id'))
  if (!id) return null
  return {
    id,
    name: str(field(row, 'name')) ?? id,
    description: str(field(row, 'description')) ?? null,
    enabled: field(row, 'enabled') === true,
    configured: field(row, 'configured') === true,
    gatewayRunning: field(row, 'gateway_running') !== false,
    state: str(field(row, 'state')) ?? null,
    errorMessage: str(field(row, 'error_message')) ?? null
  }
}

/** Someone who messaged a Bot on a messaging app and waits for your OK (`GET /api/pairing`). Hermes never sends the code they were given, only the request's ID. */
export interface PairingRequest {
  platform: string
  requestId: string
  userId: string
  userName: string | null
  ageMinutes: number | null
}

/** Someone allowed to message the Bots on a messaging app. */
export interface PairedUser {
  platform: string
  userId: string
  userName: string | null
}

export const pairingId = (request: PairingRequest) => `${request.platform}/${request.requestId}`
export const pairedId = (user: PairedUser) => `${user.platform}/${user.userId}`

/** Their name if they have one, else their ID on the app. */
export function displayName(person: { userId: string; userName: string | null }): string {
  return person.userName || person.userId
}

/** `GET /api/pairing`. Requests from before Hermes gave them IDs can be approved only with their code, so they're left out. */
export function parsePairing(value: unknown): { pending: PairingRequest[]; approved: PairedUser[] } | null {
  if (!isObject(value) || !Array.isArray(value.pending) || !Array.isArray(value.approved)) return null
  const text = (row: unknown, key: string) => {
    const raw = field(row, key)
    return typeof raw === 'number' ? String(raw) : (str(raw) ?? '')
  }
  const pending = value.pending.flatMap((row): PairingRequest[] => {
    const requestId = text(row, 'request_id')
    const platform = text(row, 'platform')
    if (!requestId || !platform) return []
    const age = field(row, 'age_minutes')
    return [{ platform, requestId, userId: text(row, 'user_id'), userName: nonBlank(str(field(row, 'user_name'))) ?? null, ageMinutes: typeof age === 'number' ? age : null }]
  })
  const approved = value.approved.flatMap((row): PairedUser[] => {
    const platform = text(row, 'platform')
    const userId = text(row, 'user_id')
    return platform && userId ? [{ platform, userId, userName: nonBlank(str(field(row, 'user_name'))) ?? null }] : []
  })
  return { pending, approved }
}

/** "Telegram · asked 6 min ago". */
export function askedLine(request: PairingRequest, app: string): string {
  const minutes = request.ageMinutes
  if (minutes === null) return app
  if (minutes < 1) return `${app} · asked just now`
  const hours = Math.floor(minutes / 60)
  const rest = Math.round(minutes % 60)
  const age = hours > 0 ? (rest > 0 ? `${hours} hr, ${rest} min` : `${hours} hr`) : `${rest} min`
  return `${app} · asked ${age} ago`
}

/**
 * What connecting an app came to: Hermes is restarting to start it, started it at once, is starting
 * it without a restart (`platforms.changed` says when it's up), or saved it for its next restart.
 */
export type MessagingRestart = { kind: 'restarting' } | { kind: 'applied' } | { kind: 'connecting' } | { kind: 'needsRestart'; reason: string | null }

/** An onboarding apply, which restarts Hermes on 0.23 and 1.0 alike. `restart_busy`: Bots were answering, so Hermes refused, and `restart_error` says so. */
export function appliedRestart(reply: unknown): MessagingRestart {
  if (field(reply, 'restart_started') === true || field(reply, 'needs_restart') === false) return { kind: 'restarting' }
  return { kind: 'needsRestart', reason: firstLine(str(field(reply, 'restart_error'))) }
}

/**
 * A save with `PUT /api/messaging/platforms/{id}`. A Hermes that starts channels itself answers
 * `live` (`hot_served` is its twin): `applied` false means only a restart applies the save, and
 * `detail` says why. No answer at all: an older Hermes, which starts it on its next restart.
 * Decided from the answer, never the version.
 */
export function savedRestart(reply: unknown): MessagingRestart {
  const live = field(reply, 'live')
  const applied = typeof field(live, 'applied') === 'boolean' ? field(live, 'applied') : field(reply, 'hot_served')
  if (typeof applied !== 'boolean') return { kind: 'needsRestart', reason: null }
  if (!applied) return { kind: 'needsRestart', reason: firstLine(str(field(live, 'detail'))) }
  const state = str(field(live, 'state'))
  return state === 'connected' || state === 'shared' ? { kind: 'applied' } : { kind: 'connecting' }
}

/** What a finished connect says, in a sentence. */
export function restartWords(outcome: MessagingRestart, name: string): string {
  switch (outcome.kind) {
    case 'applied':
      return `${name} is connected.`
    case 'connecting':
      return 'Connecting…'
    case 'restarting':
      return `Saved. Hermes is restarting to start ${name}.`
    case 'needsRestart':
      return outcome.reason ? `Saved, but Hermes didn’t restart: ${outcome.reason}. Restart Hermes to start ${name}.` : `Saved. ${name} starts when Hermes restarts.`
  }
}

/**
 * A messaging app Hermes can add from its plugin catalog, such as Feishu, which left Hermes's core
 * in 1.0: the `available` rows. Hermes lists only the official and verified ones not here yet.
 */
export interface MessagingCatalogApp {
  /** The catalog's name for it, which the install route takes. */
  name: string
  title: string
  /** Its first sentence. */
  summary: string | null
  /** What Hermes's catalog wants you to know first, such as who runs the service. */
  disclosure: string | null
  /** Why Hermes won't add it from here, such as installs being turned off. Empty when it will. */
  blockedReason: string | null
}

/** The `available` rows. A row Hermes changes the shape of mustn't hide the apps, so this never throws. */
export function parseCatalog(value: unknown): MessagingCatalogApp[] {
  return rows(value).flatMap((row): MessagingCatalogApp[] => {
    const name = str(field(row, 'name'))
    const title = str(field(row, 'title'))
    if (!name || !title) return []
    return [{ name, title, summary: str(field(row, 'summary')) ?? null, disclosure: str(field(row, 'disclosure')) ?? null, blockedReason: str(field(row, 'blocked_reason')) ?? null }]
  })
}

/** Hermes adds it when asked. Otherwise the main Bot sets it up in its chat. */
export function canInstall(app: MessagingCatalogApp): boolean {
  return !app.blockedReason
}

/** Hermes's catalog note, when it has one, else what Install does. */
export function installMessage(app: MessagingCatalogApp): string {
  return app.disclosure || 'Hermes adds it from its plugin catalog. Then you set it up.'
}

/** What "Set up with Hermes" asks the main Bot in Ask Hermes, for a platform without built-in steps. Ask Hermes adds the line about plans, approval and keys. */
export function messagingSetupRequest(platform: { name: string }): string {
  return `Connect ${platform.name} so I can message my Bots there.`
}

/** What Ask Hermes asks the main Bot for a catalog app Hermes won't install from the app, such as when its installs are turned off. */
export function messagingInstallRequest(app: MessagingCatalogApp): string {
  return `Install ${app.title} and connect it so I can message my Bots there.`
}
