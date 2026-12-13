/**
 * Port of HermesKit/Transport/CanonicalProtocol.swift.
 *
 * What the gateway's canonical session protocol (the Webapp `hermes gateway` runs itself) asks a
 * client to remember, and the translation between it and the legacy shapes the rest of the app
 * speaks. `CanonicalChannel` keeps one per socket. Nothing here touches the network.
 *
 * The gateway fences every session: `revision` for edits, `execution_generation` for anything
 * aimed at a turn, and the `subscription_id` an attach returned. Both numbers move on every turn
 * and edit, so they're taken from every result, refusal and event. Approvals and questions come
 * as events here, not requests, and are handed on as the requests the app already answers.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { at, bool, field, int, isObject, type JSONObject, nonBlank, rows, sameJSON, str } from '@/gateway/json'

export interface CanonicalSession {
  /** Sent with every call about the session: the gateway routes a Bot's sessions by it. */
  profile?: string
  generation?: number
  revision?: number
  subscriptionId?: string
  /** The session's own event numbering; `seq` starts again when it changes. */
  replayEpoch?: string
  lastSeq: number
  /** Images uploaded for the next message. Uploads only stage them here: they reach the agent as the message's attachments. */
  stagedImages: JSONObject[]
  /** What a model switch that asked for a yes came with, for the switch that says yes. */
  modelConfirmation?: string
}

/** An approval or question the gateway asked as an event, under the ID the app answers by. */
export interface CanonicalPrompt {
  kind: 'approval' | 'clarify'
  sessionId: string
  generation: number
}

/** A request the app answers, as the legacy protocol sent it: `{id, method, params}`. */
export interface PlainRequest {
  id: string
  method: string
  params: JSONObject
}

export type Inbound = { event: GatewayEvent } | { request: PlainRequest }

/** Methods that take `profile` next to `session_id`. Others refuse keys they don't know. */
export const profileRouted = new Set([
  'session.resume', 'session.info', 'session.history', 'session.events.since', 'session.interrupt',
  'session.steer', 'session.mutate', 'session.detach', 'prompt.submit', 'prompt.cancel', 'prompt.btw',
  'prompt.background', 'prompt.resume_queue',
  'approval.respond', 'clarify.respond', 'message.react', 'file.attach', 'image.attach_bytes',
  'commands.catalog', 'command.dispatch', 'slash.exec', 'model.options', 'config.set', 'reload.mcp',
  'connection.respond', 'session.control', 'session.control.read', 'process.list',
  // Hermes 1.0's, as HermesKit has them, for the ports that call them.
  'process.kill', 'process.stop', 'session.export', 'subagent.list', 'subagent.tail', 'subagent.steer',
  'subagent.interrupt', 'session.worktrees'
])

export class CanonicalProtocol {
  readonly sessions = new Map<string, CanonicalSession>()
  readonly prompts = new Map<string, CanonicalPrompt>()

  session(id: string): CanonicalSession | undefined {
    return this.sessions.get(id)
  }

  update(id: string, change: (session: CanonicalSession) => void) {
    const session = this.sessions.get(id) ?? { lastSeq: 0, stagedImages: [] }
    change(session)
    this.sessions.set(id, session)
  }

  forget(id: string) {
    this.sessions.delete(id)
    for (const [key, prompt] of this.prompts) if (prompt.sessionId === id) this.prompts.delete(key)
  }

  /** `params` with the profile its session lives in, when the call names a session but no profile. */
  routed(method: string, params: JSONObject): JSONObject {
    if (!profileRouted.has(method) || params.profile !== undefined) return params
    const id = str(params.session_id) ?? str(at(params, 'owner', 'session_id'))
    const profile = id === undefined ? undefined : this.sessions.get(id)?.profile
    if (profile === undefined) return params
    return { ...params, profile }
  }

  // MARK: - Fences

  /**
   * Takes the newest fences from anything about a session: a receipt, a refusal's data,
   * `session.info` or `session.updated`. They only move forward; a replayed receipt can be older.
   */
  absorbFences(value: unknown, id: string) {
    this.update(id, (session) => {
      const generation = int(field(value, 'execution_generation'))
      if (generation !== undefined) session.generation = Math.max(session.generation ?? generation, generation)
      const revision = int(field(value, 'revision'))
      if (revision !== undefined) session.revision = Math.max(session.revision ?? revision, revision)
    })
  }

  /** An attach's snapshot (`session.resume`, `session.create`): fences, subscription and numbering. */
  absorbSnapshot(result: unknown, profile: string | undefined) {
    const id = str(field(result, 'session_id'))
    if (id === undefined) return
    this.absorbFences(result, id)
    this.update(id, (session) => {
      if (profile !== undefined) session.profile = profile
      const subscription = str(field(result, 'subscription_id'))
      if (subscription !== undefined) session.subscriptionId = subscription
      const epoch = str(field(result, 'replay_epoch'))
      if (epoch !== undefined && epoch !== session.replayEpoch) {
        session.replayEpoch = epoch
        session.lastSeq = 0
      }
      session.lastSeq = Math.max(session.lastSeq, int(field(result, 'last_sequence')) ?? 0)
    })
  }

  // MARK: - Attaching

  /**
   * An attach's snapshot in the legacy shape: display rows as `messages`, the approvals and
   * questions waiting as `open_requests`, and a running turn as `inflight`.
   */
  legacySnapshot(result: unknown, replySoFar: string | null): unknown {
    const id = str(field(result, 'session_id'))
    if (!isObject(result) || id === undefined) return result
    const object: JSONObject = { ...result }
    if (result.display_messages !== undefined) object.messages = result.display_messages
    const open: unknown[] = [...rows(result.open_requests)]
    for (const prompt of rows(result.prompts)) {
      const request = this.request(prompt, id)
      if (request) open.push({ id: request.id, method: request.method, params: request.params })
    }
    object.open_requests = open
    if (bool(result.running) === true) {
      // The running prompt is usually stored already; then only the reply so far is new.
      const stored = promptRow(result) !== null
      object.inflight = {
        user: stored ? '' : (str(field(startedAdmission(result), 'text')) ?? ''),
        assistant: replySoFar ?? ''
      }
    }
    return object
  }

  // MARK: - Events

  /**
   * One event frame's `params`, as what the app should see: nothing for a frame already seen or
   * one that means nothing to it, a request for an approval or question.
   */
  inbound(params: unknown): Inbound[] {
    const type = str(field(params, 'type'))
    if (type === undefined) return []
    const sessionId = nonBlank(str(field(params, 'session_id')))
    let payload: unknown = field(params, 'payload') ?? null
    const seq = int(field(params, 'seq'))
    if (sessionId !== undefined) {
      const generation = int(field(params, 'execution_generation'))
      if (generation !== undefined) this.absorbFences({ execution_generation: generation }, sessionId)
      const epoch = str(field(params, 'replay_epoch'))
      if (seq !== undefined && epoch !== undefined) {
        let seen = false
        this.update(sessionId, (session) => {
          if (session.replayEpoch !== epoch) {
            session.replayEpoch = epoch
            session.lastSeq = 0
          }
          seen = seq <= session.lastSeq
          session.lastSeq = Math.max(session.lastSeq, seq)
        })
        // Attaching again replays frames the snapshot already has.
        if (seen) return []
      }
    }
    const event = (eventType: string, eventPayload: unknown): Inbound[] => [
      {
        event: {
          type: eventType,
          ...(sessionId !== undefined ? { session_id: sessionId } : {}),
          ...(seq !== undefined ? { seq } : {}),
          payload: eventPayload
        } as GatewayEvent
      }
    ]
    switch (type) {
      case 'session.info':
      case 'session.updated':
        if (sessionId !== undefined) this.absorbFences(payload, sessionId)
        break
      case 'approval.request':
      case 'clarify.request': {
        if (sessionId === undefined) return []
        const request = this.request(payload, sessionId)
        return request ? [{ request }] : []
      }
      case 'approval.settled':
      case 'clarify.settled': {
        // Answered here or elsewhere, timed out, or the turn ended: the gateway doesn't say which.
        const id = str(field(payload, 'prompt_id'))
        if (id === undefined) return []
        this.prompts.delete(id)
        return event('request.cancel', { id, reason: 'resolved' })
      }
      case 'message.delta':
        // Where one stretch of streamed text ends, as `already_streamed` said in the legacy protocol.
        if (field(payload, 'text') === null) return event('message.interim', { already_streamed: true })
        break
      case 'message.complete': {
        // A queued message taken back, or steered into the running reply: no turn of its own ran, so none ends.
        const outcome = str(field(payload, 'outcome'))
        if (field(payload, 'status') === undefined && (outcome === 'cancelled' || outcome === 'steered')) return []
        break
      }
      case 'tool.complete':
        payload = legacyToolResult(payload)
        break
    }
    return event(type, payload)
  }

  // MARK: - Approvals and questions

  /** An `approval.request` or `clarify.request` payload as the request the app answers. */
  request(prompt: unknown, id: string): PlainRequest | null {
    const promptId = str(field(prompt, 'prompt_id'))
    const generation = int(field(prompt, 'execution_generation'))
    if (promptId === undefined || generation === undefined) return null
    switch (str(field(prompt, 'kind'))) {
      case 'approval':
        this.prompts.set(promptId, { kind: 'approval', sessionId: id, generation })
        return {
          id: promptId,
          method: 'approval',
          params: {
            session_id: id,
            command: field(prompt, 'command') ?? '',
            description: field(prompt, 'description') ?? '',
            choices: field(prompt, 'choices') ?? []
          }
        }
      case 'clarify': {
        this.prompts.set(promptId, { kind: 'clarify', sessionId: id, generation })
        const question = {
          qid: promptId,
          question: field(prompt, 'question') ?? '',
          choices: field(prompt, 'choices') ?? [],
          multi_select: field(prompt, 'multi_select') ?? false
        }
        return { id: promptId, method: 'clarify', params: { session_id: id, questions: [question] } }
      }
      default:
        return null
    }
  }

  /**
   * The call that answers an approval or question asked as an event, or `null` for a request the
   * gateway sent as one (answered with a plain response).
   */
  answer(id: string, result: JSONObject): { method: string; params: JSONObject } | null {
    const prompt = this.prompts.get(id)
    if (!prompt) return null
    this.prompts.delete(id)
    const params: JSONObject = { session_id: prompt.sessionId, execution_generation: prompt.generation, prompt_id: id }
    if (prompt.kind === 'approval') {
      params.choice = result.choice ?? 'deny'
      return { method: 'approval.respond', params }
    }
    // An empty answer is a skip.
    params.answer = str(at(result, 'answers', id)) ?? ''
    return { method: 'clarify.respond', params }
  }
}

/** The admission the running turn is working on. */
export function startedAdmission(snapshot: unknown): unknown {
  return rows(field(snapshot, 'pending')).find((row) => str(field(row, 'status')) === 'started')
}

/**
 * The text a turn has streamed so far, from the session's replay frames, less what `snapshot`
 * already shows: Hermes stores a stretch that ends in tool calls ("On it…") before the tools run,
 * so the snapshot's rows hold it as well.
 */
export function replyText(frames: unknown, admission: string, last: number | null = null, snapshot: unknown = null): string {
  const stretches = ['']
  for (const frame of rows(frames)) {
    if (str(field(frame, 'type')) !== 'message.delta' || str(field(frame, 'admission_id')) !== admission) continue
    if (last !== null && (int(field(frame, 'seq')) ?? 0) > last) continue
    // A delta without text ends one stretch.
    const text = str(at(frame, 'payload', 'text'))
    if (text !== undefined) stretches[stretches.length - 1] += text
    else stretches.push('')
  }
  const stored = storedReplies(snapshot)
  return stretches
    .filter((stretch) => {
      const index = stored.indexOf(stretch.trim())
      if (index < 0) return true
      stored.splice(index, 1)
      return false
    })
    .join('')
}

/** The running turn's replies the snapshot holds: assistant rows after its prompt's row. */
function storedReplies(snapshot: unknown): string[] {
  const prompt = promptRow(snapshot)
  if (prompt === null) return []
  return rows(field(snapshot, 'display_messages'))
    .slice(prompt + 1)
    .filter((row) => str(field(row, 'role')) === 'assistant')
    .map((row) => nonBlank(str(field(row, 'text'))?.trim()))
    .filter((text): text is string => text !== undefined)
}

/**
 * Where the snapshot stores the running turn's prompt, if it does yet. Yours carries its submission
 * id. One Hermes started (a routine's result, another Bot's message) carries none, but is stored as
 * the newest user row, with a display kind.
 */
function promptRow(snapshot: unknown): number | null {
  const started = startedAdmission(snapshot)
  const input = str(field(started, 'input_id'))
  const list = rows(field(snapshot, 'display_messages'))
  if (input !== undefined) {
    for (let index = list.length - 1; index >= 0; index--) {
      if (str(at(list[index], 'display_metadata', 'submission_id')) === input) return index
    }
  }
  let newest = -1
  for (let index = list.length - 1; index >= 0; index--) {
    if (str(field(list[index], 'role')) === 'user') {
      newest = index
      break
    }
  }
  if (newest < 0 || str(field(list[newest], 'display_kind')) === undefined) return null
  if (!sameJSON(field(list[newest], 'text'), field(started, 'text'))) return null
  return newest
}

/** The approvals and questions asked in replay `frames` and not settled since. */
export function waitingPrompts(frames: unknown): unknown[] {
  let waiting: unknown[] = []
  for (const frame of rows(frames)) {
    const type = str(field(frame, 'type'))
    const id = at(frame, 'payload', 'prompt_id')
    if (type === undefined || id === undefined) continue
    if (type === 'approval.request' || type === 'clarify.request') waiting.push(field(frame, 'payload'))
    else if (type === 'approval.settled' || type === 'clarify.settled') waiting = waiting.filter((prompt) => !sameJSON(field(prompt, 'prompt_id'), id))
  }
  return waiting
}

/** `tool.complete` sends its result as JSON text and says failure with `is_error`. */
export function legacyToolResult(payload: unknown): unknown {
  if (!isObject(payload)) return payload
  let result: unknown = payload.result ?? null
  if (typeof result === 'string') {
    try {
      result = JSON.parse(result)
    } catch {
      // Plain text stays text.
    }
  }
  if (payload.is_error === true && (field(result, 'error') === undefined || field(result, 'error') === null)) {
    const reason = str(result) ?? str(payload.result) ?? 'failed'
    result = isObject(result) ? { ...result, error: reason } : { error: reason }
  }
  return { ...payload, result }
}

/** `config.set model`'s value, `<model> --provider <provider> --session`. */
export function modelPick(value: string): { model: string; provider?: string } | null {
  const words = value.split(' ').filter((word) => word !== '' && word !== '--session')
  let provider: string | undefined
  const index = words.indexOf('--provider')
  if (index >= 0 && index + 1 < words.length) {
    provider = words[index + 1]
    words.splice(index, 2)
  }
  if (words.length !== 1) return null
  return { model: words[0], ...(provider !== undefined ? { provider } : {}) }
}

/**
 * A model switch's receipt as `config.set` answered: asking for a yes, held for the next turn, or
 * done, with any warning.
 */
export function legacyModelResult(receipt: unknown): JSONObject {
  const result: JSONObject = {}
  const status = str(field(receipt, 'status'))
  if (status === 'confirmation_required' || bool(field(receipt, 'confirm_required')) === true) {
    result.confirm_required = true
    result.confirm_message = field(receipt, 'confirm_message') ?? null
  }
  if (status === 'deferred') result.deferred = true
  const warnings = [...rows(field(receipt, 'warnings')).map(str), str(field(receipt, 'warning'))].filter((text): text is string => text !== undefined)
  if (warnings.length > 0) result.warning = warnings.join(' ')
  return result
}
