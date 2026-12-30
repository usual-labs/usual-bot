/**
 * The gateway's own listener speaks the canonical session protocol; the app speaks the legacy one.
 * Each legacy call becomes what the canonical gateway takes, and its result the legacy shape. Calls
 * with nothing to translate go as they are, with their session's `profile`. One per socket: the
 * link resets it when the socket goes.
 */
import { JsonRpcGatewayError } from '@vendor/hermes/json-rpc-channel'
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import {
  CanonicalProtocol,
  legacyModelResult,
  modelPick,
  replyText,
  startedAdmission,
  waitingPrompts
} from '@/gateway/canonical'
import { errorWords } from '@/gateway/errors'
import { bool, field, int, isObject, type JSONObject, rows, sameJSON, str, uuid } from '@/gateway/json'
import { lastSentRow } from '@/model/chat/gatewayTurn'

/** Swift's default call timeout. */
export const defaultTimeoutMs = 30_000

/**
 * A JSON-RPC error from the gateway, in words for the page (`GatewayError.rpc`). Still a
 * `JsonRpcGatewayError`, with its `code` and `data`, for code that reads the vendored client's.
 */
export class GatewayRPCError extends JsonRpcGatewayError {
  declare readonly code: number

  constructor(
    code: number,
    message: string,
    /** The canonical refusal's `data.reason`, when it gave one. */
    readonly reason?: string,
    readonly detail?: string,
    data?: unknown
  ) {
    super(message, { code, data: data ?? (reason === undefined ? undefined : { reason, detail }) })
    this.name = 'GatewayRPCError'
  }
}

/** The gateway's answer didn't have what it should (`GatewayError.invalidResponse`). */
export class InvalidResponse extends Error {
  constructor() {
    super(errorWords.invalidResponse)
    this.name = 'InvalidResponse'
  }
}

/**
 * A refusal from the canonical protocol: `data.reason` says why, and for a stale fence the fresh
 * fences come with it (taken in `send`).
 */
export class CanonicalRefusal extends Error {
  constructor(
    readonly code: number,
    readonly reason: string,
    readonly gatewayMessage: string,
    readonly detail?: string
  ) {
    super(gatewayMessage)
    this.name = 'CanonicalRefusal'
  }

  /** The refusal in words. Session refusals' message is only the reason; others, such as a connector's, keep the gateway's own message. */
  get gatewayError(): GatewayRPCError {
    const words = this.gatewayMessage === this.reason ? describeRefusal(this.reason, this.detail) : this.gatewayMessage
    return new GatewayRPCError(this.code, words, this.reason, this.detail)
  }
}

export function describeRefusal(reason: string, detail?: string): string {
  switch (reason) {
    case 'not_found':
      return 'Hermes can’t find this chat any more. Open it again.'
    case 'permission_denied':
      return 'Hermes didn’t allow that. Reconnect and try again.'
    case 'profile_mismatch':
      return 'This gateway doesn’t run this Bot, so it can’t open here.'
    case 'runtime_draining':
      return 'Hermes is restarting. Try again in a moment.'
    case 'session_busy':
      return 'The Bot is busy with this chat. Try again when it’s done.'
    case 'queue_full':
      return 'Too many messages are waiting. Try again in a moment.'
    case 'stale_generation':
      return 'That reply has already ended.'
    case 'storage_unavailable':
      return 'Hermes couldn’t reach its storage. Try again.'
    case 'model_resolution_failed':
      return 'Hermes couldn’t find that model.'
    case 'launch_credentials_unavailable':
      return 'Hermes has no working sign-in for that model’s provider.'
    case 'runtime_coordination_required':
      return 'Hermes can’t run rooms right now. Restart it and try again.'
    case 'unsupported_command':
      return detail ?? 'Hermes doesn’t run that command here.'
    case 'export_too_large':
      return 'This chat is too long for Hermes to export.'
    case 'invalid_params':
      return detail !== undefined ? `Hermes didn’t accept the request: ${detail}` : 'Hermes didn’t accept the request. Try updating Usual Bot or Hermes.'
    default:
      return detail ?? `Hermes refused: ${reason.replaceAll('_', ' ')}.`
  }
}

/** Sends one call as it is and gives its result: the vendored client's `request`. */
export type RawSend = (method: string, params: JSONObject, timeoutMs: number) => Promise<unknown>

export class CanonicalChannel {
  canonical = new CanonicalProtocol()

  constructor(private readonly raw: RawSend) {}

  /** A new socket: the gateway knows nothing of this app's sessions on it. */
  reset() {
    this.canonical = new CanonicalProtocol()
  }

  async call(method: string, params: JSONObject = {}, timeoutMs = defaultTimeoutMs): Promise<unknown> {
    try {
      return await this.translate(method, params, timeoutMs)
    } catch (error) {
      if (error instanceof CanonicalRefusal) throw error.gatewayError
      throw error
    }
  }

  /** Sends `method` as it is, taking the fences and attach details from its answer before the frames that follow it are read. */
  async send(method: string, params: JSONObject, timeoutMs: number): Promise<unknown> {
    const session = str(params.session_id)
    const profile = str(params.profile)
    let result: unknown
    try {
      result = await this.raw(method, params, timeoutMs)
    } catch (error) {
      if (error instanceof JsonRpcGatewayError) {
        const data = error.data
        const reason = str(field(data, 'reason'))
        if (reason !== undefined) {
          // A refusal over a stale fence carries the fresh ones.
          if (session !== undefined && data !== undefined) this.canonical.absorbFences(data, session)
          throw new CanonicalRefusal(error.code ?? 0, reason, error.message, str(field(data, 'detail')))
        }
        throw new GatewayRPCError(error.code ?? 0, error.message, undefined, undefined, error.data)
      }
      throw error
    }
    if (method === 'session.resume' || method === 'session.create') this.canonical.absorbSnapshot(result, profile)
    else if (session !== undefined) this.canonical.absorbFences(result, session)
    return result
  }

  private routedSend(method: string, params: JSONObject, timeoutMs: number) {
    return this.send(method, this.canonical.routed(method, params), timeoutMs)
  }

  private async translate(method: string, params: JSONObject, timeoutMs: number): Promise<unknown> {
    const session = str(params.session_id)
    if (method === 'session.resume') {
      const fields = { ...params, display_projection: true }
      const result = await this.send(method, fields, timeoutMs)
      // Catching up (`BotChat.catchUp`): the chat has its reply so far, and the replay the rest.
      if (params.omit_messages === true) return this.canonical.legacySnapshot(result, null)
      return this.snapshot(result, timeoutMs)
    }
    if (method === 'session.create') return this.create(params, timeoutMs)
    if (session === undefined) return this.routedSend(method, params, timeoutMs)
    switch (method) {
      case 'session.close':
        return this.detach(session, timeoutMs)
      case 'prompt.submit':
        return this.submit(params, session, timeoutMs)
      case 'image.attach_bytes': {
        const result = await this.routedSend(method, params, timeoutMs)
        const path = field(result, 'path')
        if (bool(field(result, 'attached')) === true && path !== undefined) {
          this.canonical.update(session, (staged) => staged.stagedImages.push({ path, mime: field(result, 'mime') ?? 'image/png' }))
        }
        return result
      }
      case 'image.detach':
        // Uploads are only staged, so taking one back is leaving it out of the next message.
        this.canonical.update(session, (staged) => {
          staged.stagedImages = staged.stagedImages.filter((image) => !sameJSON(image.path, params.path))
        })
        return {}
      case 'session.steer':
        return this.steer(params, session, timeoutMs)
      case 'session.interrupt':
        return this.interrupt(params, session, timeoutMs)
      case 'session.undo':
        return this.rewind(session, timeoutMs)
      case 'session.usage': {
        const info = await this.routedSend('session.info', { session_id: session }, timeoutMs)
        return field(info, 'usage') ?? {}
      }
      case 'session.compress': {
        const payload: JSONObject = {}
        if (params.focus !== undefined) payload.focus = params.focus
        return this.mutate(session, 'compress', payload, timeoutMs)
      }
      case 'session.branch':
        return this.branch(params, session, timeoutMs)
      case 'session.title':
        return this.mutate(session, 'rename', { title: params.title }, timeoutMs, str(params.profile))
      case 'session.delete':
        return this.mutate(session, 'delete', {}, timeoutMs, str(params.profile))
      case 'session.events.since': {
        const fields = { ...params }
        const epoch = this.canonical.session(session)?.replayEpoch
        if (fields.replay_epoch === undefined && epoch !== undefined) fields.replay_epoch = epoch
        return this.routedSend(method, fields, timeoutMs)
      }
      case 'config.set':
        if (params.key === 'model') return this.switchModel(params, session, timeoutMs)
        return this.routedSend(method, params, timeoutMs)
      default:
        return this.routedSend(method, params, timeoutMs)
    }
  }

  // MARK: - Attaching

  /**
   * A replay's frames (`session.events.since`) as the events the app sees, marked seen like live
   * ones. Approvals and questions are left out: the attach's snapshot lists those waiting.
   */
  replayed(frames: unknown): GatewayEvent[] {
    return rows(frames).flatMap((frame) => this.canonical.inbound(frame).flatMap((inbound) => ('event' in inbound ? [inbound.event] : [])))
  }

  /** The legacy shape of an attach's snapshot. A turn running then has its reply so far only in the session's replay frames, so they're read for it. */
  private async snapshot(result: unknown, timeoutMs: number): Promise<unknown> {
    let reply: string | null = null
    const session = str(field(result, 'session_id'))
    const admission = str(field(startedAdmission(result), 'admission_id'))
    const epoch = str(field(result, 'replay_epoch'))
    const last = int(field(result, 'last_sequence'))
    if (bool(field(result, 'running')) === true && session !== undefined && admission !== undefined && epoch !== undefined && isObject(result)) {
      const frames = await this.replay(session, epoch, last ?? 0, timeoutMs)
      if (frames !== null) {
        // Only up to the snapshot: what came after arrives as live events, the turn's end too.
        reply = replyText(field(frames, 'events'), admission, last ?? null, result)
        // Asked while this was read, after the snapshot: until the chat attaches, nothing shows them.
        const asked = waitingPrompts(field(frames, 'events'))
        const known = new Set(rows(result.prompts).map((prompt) => str(field(prompt, 'prompt_id'))))
        result = { ...result, prompts: [...rows(result.prompts), ...asked.filter((prompt) => !known.has(str(field(prompt, 'prompt_id')) ?? ''))] }
      }
    }
    return this.canonical.legacySnapshot(result, reply)
  }

  /**
   * The session's recent frames. Hermes keeps a session's last 512, fewer when they're large, and
   * asking for more than it kept gets none at all (`truncated`), so this asks for less.
   */
  private async replay(session: string, epoch: string, latest: number, timeoutMs: number): Promise<unknown | null> {
    for (const window of [511, 127]) {
      const frames: unknown = await this.routedSend(
        'session.events.since',
        { session_id: session, replay_epoch: epoch, last_sequence: Math.max(0, latest - window) },
        timeoutMs
      ).catch(() => null)
      if (frames !== null && bool(field(frames, 'truncated')) !== true) return frames
      if (frames === null || latest <= window) return null
    }
    return null
  }

  /**
   * Creating with a title finds the chat with that title first, so two apps opening at once can't
   * make two. `tui`, as Hermes's own terminal: the push plugin listens to chats people type in, and
   * a chat's source can't change once it's made.
   */
  private async create(params: JSONObject, timeoutMs: number): Promise<unknown> {
    const fields: JSONObject = { ...params }
    fields.source = fields.source ?? 'tui'
    fields.request_id = fields.request_id ?? uuid()
    const created = await this.send('session.create', fields, timeoutMs)
    const session = str(field(created, 'session_id'))
    if (session === undefined) throw new InvalidResponse()
    // Its snapshot has stored rows; attaching again sends the rows a chat shows.
    const resume: JSONObject = { session_id: session, display_projection: true }
    if (fields.profile !== undefined) resume.profile = fields.profile
    return this.snapshot(await this.send('session.resume', resume, timeoutMs), timeoutMs)
  }

  /** Stops this app watching the session. Others may still be, so the session itself stays. */
  private async detach(session: string, timeoutMs: number): Promise<unknown> {
    const subscription = this.canonical.session(session)?.subscriptionId
    if (subscription === undefined) return {}
    const params = this.canonical.routed('session.detach', { session_id: session, subscription_id: subscription })
    this.canonical.forget(session)
    return this.send('session.detach', params, timeoutMs)
  }

  // MARK: - Turns

  private async submit(params: JSONObject, session: string, timeoutMs: number): Promise<unknown> {
    const fields: JSONObject = { ...params }
    // The dashboard cuts the chat as it takes the message. Here the cut is its own fenced edit on
    // the row, then a plain message, as Hermes's desktop app does it.
    const row = fields.truncate_before_row_id
    if (row !== undefined) {
      for (const key of ['truncate_before_row_id', 'confirm_truncate', 'confirm_deep_truncate', 'confirm_empty_truncate']) delete fields[key]
      await this.mutate(session, 'rewind', { target_message_id: row }, timeoutMs)
    }
    // Lets the gateway tell a retry from a second message.
    fields.submission_id = fields.submission_id ?? uuid()
    // A queued message names its own images, uploaded while a reply ran: they leave the staged
    // ones, and any others stay staged for the next message. The gateway's own word on an image's
    // type wins while it's still staged here.
    if (Array.isArray(fields.attachments)) {
      const named = fields.attachments as unknown[]
      const staged = this.canonical.session(session)?.stagedImages ?? []
      const paths = named.map((image) => field(image, 'path'))
      if (named.length === 0) delete fields.attachments
      else fields.attachments = named.map((image) => staged.find((item) => sameJSON(item.path, field(image, 'path'))) ?? image)
      this.canonical.update(session, (state) => {
        state.stagedImages = state.stagedImages.filter((image) => !paths.some((path) => sameJSON(path, image.path)))
      })
      return this.routedSend('prompt.submit', fields, timeoutMs)
    }
    const staged = this.canonical.session(session)?.stagedImages ?? []
    if (staged.length > 0) fields.attachments = staged
    const result = await this.routedSend('prompt.submit', fields, timeoutMs)
    this.canonical.update(session, (state) => {
      state.stagedImages = []
    })
    return result
  }

  /** `rejected` tells the app the turn has ended, so it sends the text as the next message. */
  private async steer(params: JSONObject, session: string, timeoutMs: number): Promise<unknown> {
    const generation = this.canonical.session(session)?.generation
    if (generation === undefined) return { status: 'rejected' }
    try {
      const result = await this.routedSend('session.steer', { ...params, execution_generation: generation }, timeoutMs)
      // Nothing running took it, so it can go as the next message.
      if (bool(field(result, 'delivered')) === false) return { status: 'rejected' }
      // A plain "rejected" can follow delivery (`CanonicalCorrectionAck` in Hermes's contract).
      if (str(field(result, 'status')) === 'rejected') return { status: 'unconfirmed' }
      return result
    } catch (error) {
      if (error instanceof CanonicalRefusal && ['stale_generation', 'execution_not_ready', 'unsupported_control', 'session_idle'].includes(error.reason)) {
        return { status: 'rejected' }
      }
      throw error
    }
  }

  /**
   * Stops the running turn. The gateway moves the generation when it takes a message, before the
   * turn's first event, so a refusal for an old one is tried once more on the one it names.
   */
  private async interrupt(params: JSONObject, session: string, timeoutMs: number, retried = false): Promise<unknown> {
    const generation = this.canonical.session(session)?.generation
    if (generation === undefined) return {}
    try {
      return await this.routedSend('session.interrupt', { ...params, execution_generation: generation }, timeoutMs)
    } catch (error) {
      if (error instanceof CanonicalRefusal && error.reason === 'stale_generation' && !retried) return this.interrupt(params, session, timeoutMs, true)
      throw error
    }
  }

  // MARK: - Edits

  /**
   * Copies the chat, up to its last finished turn, into a hidden one: its ID. Hermes makes the copy in plain
   * sight, so it's hidden next, and taken back if that fails: it would show in Hermes's own apps.
   */
  private async branch(params: JSONObject, session: string, timeoutMs: number): Promise<unknown> {
    const profile = str(params.profile)
    const receipt = await this.mutate(session, 'branch', { title: params.title }, timeoutMs, profile)
    const copy = str(field(receipt, 'branched_session_id'))
    if (copy === undefined) throw new InvalidResponse()
    try {
      await this.mutate(copy, 'sidebar', { hidden: true }, timeoutMs, profile)
    } catch (error) {
      await this.mutate(copy, 'delete', {}, timeoutMs, profile).catch(() => undefined)
      throw error
    }
    return { session_id: copy }
  }

  /** Takes back the last message you sent and everything after it. */
  private async rewind(session: string, timeoutMs: number): Promise<unknown> {
    const history = await this.routedSend('session.history', { session_id: session }, timeoutMs)
    const row = lastSentRow(field(history, 'messages'))
    if (row === null) return { removed: 0 }
    const receipt = await this.mutate(session, 'rewind', { target_message_id: row }, timeoutMs)
    return { removed: field(receipt, 'rewound_count') ?? 0 }
  }

  private async switchModel(params: JSONObject, session: string, timeoutMs: number): Promise<unknown> {
    const value = str(params.value)
    const pick = value === undefined ? null : modelPick(value)
    if (!pick) return this.routedSend('config.set', params, timeoutMs)
    const payload: JSONObject = { model: pick.model }
    if (pick.provider !== undefined) payload.provider = pick.provider
    const token = this.canonical.session(session)?.modelConfirmation
    if (params.confirm_expensive_model === true && token !== undefined) payload.confirm = token
    const receipt = await this.mutate(session, 'model', payload, timeoutMs)
    this.canonical.update(session, (state) => {
      state.modelConfirmation = str(field(receipt, 'confirm'))
    })
    return legacyModelResult(receipt)
  }

  /** One `session.mutate`, fenced on the newest revision and turn. A stale fence is refused with the fresh ones, so it's tried once more on those. */
  async mutate(session: string, operation: string, payload: JSONObject, timeoutMs = defaultTimeoutMs, profile?: string): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      const fences = this.canonical.session(session)
      const fields: JSONObject = {
        session_id: session,
        request_id: uuid(),
        operation,
        payload,
        expected_revision: fences?.revision ?? 0,
        // For a chat this link hasn't attached to; otherwise it's known.
        ...(profile !== undefined && { profile })
      }
      // Renaming and hiding are the edits a running turn doesn't fence.
      if (operation !== 'rename' && operation !== 'sidebar') fields.expected_generation = fences?.generation ?? 0
      try {
        return await this.routedSend('session.mutate', fields, timeoutMs)
      } catch (error) {
        if (attempt === 0 && error instanceof CanonicalRefusal && ['revision_conflict', 'stale_generation'].includes(error.reason)) continue
        throw error
      }
    }
  }

  // MARK: - Answering

  /**
   * The call that answers a request asked as an event (an approval or a question), sent now.
   * `false` when `id` isn't one: the gateway sent it as a request, answered with a plain response.
   */
  answerPrompt(id: string, result: JSONObject): boolean {
    const answer = this.canonical.answer(id, result)
    if (!answer) return false
    const params = this.canonical.routed(answer.method, answer.params)
    this.send(answer.method, params, defaultTimeoutMs).catch(() => {
      // The answer didn't arrive; the card is gone, and the gateway asks again or gives up.
    })
    return true
  }
}
