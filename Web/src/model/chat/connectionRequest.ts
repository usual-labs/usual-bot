/**
 * Port of HermesKit/Chat/ConnectionRequest.swift, and `ConnectionCard` from
 * ChatThread+Connections.swift. The apps themselves (`ConnectionTarget`) are shared with the Apps
 * page (`model/apps/connectionTarget.ts`).
 *
 * The Bot asked to connect apps (Hermes's `manage_connections`): hosted connectors such as Gmail,
 * which sign in through the Nous Portal, or MCP servers on the gateway. Hermes keeps one of these
 * open per chat and holds the Bot's turn until every app is connected or skipped, you continue
 * without the rest, the reply is stopped, or five minutes pass. The card only says skip, approve or
 * try again; whether an app connected is Hermes's to report, in `connection.update`.
 */
import { field, int, isObject, nonBlank, num, rows, str } from '@/gateway/json'
import { type ConnectionTarget, parseTarget, targetTitle, type TargetState } from '@/model/apps/connectionTarget'

/** What you can do about one app here. */
export type ConnectionOffer =
  /** Open its sign-in page. */
  | { kind: 'signIn'; url: string }
  /** Tell Hermes to go ahead (an MCP install or switch-on that needs nothing typed). */
  | { kind: 'approve' }
  /** Start again after a failure or an expired link. */
  | { kind: 'retry' }
  /** Hermes is still getting the sign-in page. */
  | { kind: 'preparing' }
  /** It needs something this app doesn't ask for, such as an API key or a plugin review. */
  | { kind: 'elsewhere' }
  /** Connected, skipped or over. */
  | { kind: 'none' }

/** Connected or skipped: nothing more to do. */
export function isResolved(target: ConnectionTarget): boolean {
  return target.state === 'connected' || target.state === 'skipped'
}

export function connectionOffer(target: ConnectionTarget): ConnectionOffer {
  switch (target.state) {
    case 'connected':
    case 'skipped':
    case 'not_connected':
      return { kind: 'none' }
    case 'failed':
    case 'expired':
      return target.kind === 'other' || target.needsCredentials ? { kind: 'elsewhere' } : { kind: 'retry' }
    case 'pending':
    case 'initiated':
      if (target.kind === 'other' || target.needsCredentials) return { kind: 'elsewhere' }
      if (target.connectURL) return { kind: 'signIn', url: target.connectURL }
      if (target.kind === 'mcp' && target.state === 'pending' && (target.action === 'install' || target.action === 'enable')) return { kind: 'approve' }
      return { kind: 'preparing' }
  }
}

/** Why the request ended (`settled_by`). */
export type ConnectionEnding =
  /** Every app was connected or skipped. */
  | 'all_resolved'
  /** You went on without the rest. */
  | 'continue'
  /** Five minutes passed. */
  | 'deadline'
  /** The reply was stopped. */
  | 'interrupt'

const endings: ConnectionEnding[] = ['all_resolved', 'continue', 'deadline', 'interrupt']

export interface ConnectionRequest {
  /** Hermes's operation ID (`op_id`). */
  id: string
  /** The live session it belongs to. */
  sessionId: string
  /** The newest frame applied. Frames can arrive out of order; an older one changes nothing. */
  seq: number
  /** When Hermes stops waiting, in ms. */
  deadline: number
  targets: ConnectionTarget[]
  /** A list of apps to pick from (`display`), with these suggested. Done tells the Bot you've finished. `null` for a request for named apps. */
  suggested: string[] | null
  ending: ConnectionEnding | null
}

/** A connection request on screen, and what this browser is doing about it. */
export interface ConnectionCard {
  request: ConnectionRequest
  /** Apps whose sign-in page was opened here: their card waits for you to finish there. */
  opened: string[]
  /** Apps with an answer on its way to the gateway. */
  busy: string[]
  /** Why the last answer didn't go through. */
  problem: string | null
}

export const isSettled = (request: ConnectionRequest) => request.ending !== null
export const isList = (request: ConnectionRequest) => request.suggested !== null
/** The apps still waiting for you. */
export const openTargets = (request: ConnectionRequest) => request.targets.filter((target) => !isResolved(target) && target.state !== 'not_connected')

function ending(payload: unknown): ConnectionEnding | null {
  const settledAt = field(payload, 'settled_at')
  const settled = field(payload, 'settled') === true || (settledAt !== undefined && settledAt !== null)
  if (!settled) return null
  const by = str(field(payload, 'settled_by'))
  return by !== undefined && endings.includes(by as ConnectionEnding) ? (by as ConnectionEnding) : 'all_resolved'
}

/** Reads a `connection.request` payload, or the `pending_connection` a chat brings back on attach. */
export function parseConnectionRequest(payload: unknown, sessionId: string): ConnectionRequest | null {
  if (!isObject(payload)) return null
  const id = nonBlank(str(payload.op_id))
  if (id === undefined) return null
  const deadline = num(payload.deadline_at)
  const targets = rows(payload.targets)
    .map(parseTarget)
    .filter((target): target is ConnectionTarget => target !== null)
  const display = payload.display
  let suggested: string[] | null = null
  const names = field(display, 'suggested')
  if (Array.isArray(names)) suggested = names.map(str).filter((name): name is string => name !== undefined).map(targetTitle)
  else if (display !== undefined) suggested = []
  // A request for nothing would have nothing to answer.
  if (targets.length === 0 && suggested === null) return null
  return { id, sessionId, seq: int(payload.seq) ?? 0, deadline: deadline === undefined ? Date.now() + 300_000 : deadline * 1000, targets, suggested, ending: ending(payload) }
}

/**
 * Applies a `connection.update` frame, or the snapshot `connectors.connect` answers with. Every frame
 * carries all the apps; one for another request, or older than what's shown, is ignored. Returns the
 * request as it now stands, or `null` when nothing changed.
 */
export function applyConnectionFrame(request: ConnectionRequest, payload: unknown): ConnectionRequest | null {
  const frame = int(field(payload, 'seq'))
  if (str(field(payload, 'op_id')) !== request.id || frame === undefined || frame <= request.seq) return null
  let targets = request.targets
  const list = field(payload, 'targets')
  if (Array.isArray(list)) {
    targets = list
      .map(parseTarget)
      .filter((target): target is ConnectionTarget => target !== null)
      .map((target) => {
        // An account request's frames leave the link out; keep the one already held.
        if (target.connectURL !== undefined || target.state !== 'initiated') return target
        return { ...target, connectURL: request.targets.find((held) => held.name === target.name)?.connectURL }
      })
  }
  return { ...request, seq: frame, targets, ending: ending(payload) ?? request.ending }
}

// MARK: - Answers

/** `connection.respond`'s parameters: the request it answers, and `result`. */
export function connectionRespondParams(request: ConnectionRequest, result: unknown) {
  return { owner: { type: 'session', session_id: request.sessionId }, op_id: request.id, result }
}

/** Not now for every app still open. */
export function skipAnswer(request: ConnectionRequest) {
  return { targets: openTargets(request).map((target) => ({ name: target.name, status: 'skipped' })) }
}

/** Go ahead with one app: an MCP install or switch-on, or running a failed one again. */
export function approveAnswer(name: string) {
  return { targets: [{ name, status: 'approved' }] }
}

/** Done, on a list of apps. */
export const continueAnswer = { settled_by: 'continue' }

/** `connectors.connect` asking Hermes for a fresh link for a hosted app that failed or expired. */
export function retryParams(request: ConnectionRequest, name: string) {
  return { owner: { type: 'session', session_id: request.sessionId }, connectors: [name], reconnect: true }
}

// MARK: - Words

const andList = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })

export function titlesOf(targets: ConnectionTarget[]): string {
  return andList.format(targets.map((target) => target.title))
}

/** What the chat says once the request is over: one line per outcome. */
export function endNotices(request: ConnectionRequest): string[] {
  if (isList(request)) return request.ending === 'deadline' ? ['The list of apps closed after 5 minutes.'] : []
  const names = (states: TargetState[]) => titlesOf(request.targets.filter((target) => states.includes(target.state)))
  const lines: string[] = []
  const connected = names(['connected'])
  if (connected !== '') lines.push(`You connected ${connected}`)
  const skipped = names(['skipped'])
  if (skipped !== '') lines.push(`You chose Not now for ${skipped}`)
  const left = names(['not_connected', 'pending', 'initiated', 'failed', 'expired'])
  if (left !== '') {
    if (request.ending === 'deadline') lines.push(`Nobody finished connecting ${left} in time.`)
    else if (request.ending === 'interrupt') lines.push(`${left} didn’t connect: the reply was stopped.`)
    else lines.push(`You went on without ${left}.`)
  }
  return lines
}

/** What an alert says while the request waits. */
export function connectionAlertText(request: ConnectionRequest): string {
  return isList(request) ? 'Wants you to connect apps' : `Wants to connect ${titlesOf(request.targets)}`
}
