/**
 * Port of HermesKit/Chat/Approval.swift, Clarify.swift, SecretPrompt.swift and VaultPrompt.swift,
 * with `shortCommand` from CachedThread.swift.
 *
 * What the gateway waits on you for during a turn: a command to approve, the clarify tool's
 * questions, a secret or sudo password, or something for the Hermes vault. Each is answered by its
 * request ID (`ChatThread.answer…`). None is cached: the gateway sends them again on every attach.
 */
import { field, nonBlank, rows, str, trimmed } from '@/gateway/json'
import type { ApprovalKind } from '@/model/chat/approvalWords'

/** A request as the link hands it over, or as an attach's snapshot lists it (`open_requests`). */
export interface RequestLike {
  id: string
  method: string
  params: unknown
}

function sessionOf(request: RequestLike): string | undefined {
  return str(field(request.params, 'session_id'))
}

// MARK: - Approval

export type ApprovalChoice =
  /** Run it this time. */
  | 'once'
  /** Allow commands like it for the rest of this chat. */
  | 'session'
  /** Allow commands like it from now on. */
  | 'always'
  | 'deny'

const approvalChoices: ApprovalChoice[] = ['once', 'session', 'always', 'deny']

/**
 * The gateway asking whether the Bot may run a dangerous command or, in a sandbox, open a folder or
 * reach a site (`kind` in Hermes's `ApprovalRequestParams`: `access` and `network`).
 */
export interface ApprovalPrompt {
  /** The request ID the answer goes back to. */
  id: string
  sessionId: string
  /** Redacted by the gateway before it is sent. For a folder or site, its path or host. */
  command: string
  /** For a folder or site, its one line of risk. */
  description: string
  /** What the gateway offers, in its order. `deny` is always possible. */
  choices: ApprovalChoice[]
  /** A command unless the gateway says otherwise. */
  kind?: ApprovalKind
  /** A folder the Bot would change files in too, not only read. */
  readWrite?: boolean
}

export function parseApproval(request: RequestLike): ApprovalPrompt | null {
  const sessionId = sessionOf(request)
  if (request.method !== 'approval' || sessionId === undefined) return null
  let choices = rows(field(request.params, 'choices'))
    .map(str)
    .filter((choice): choice is ApprovalChoice => choice !== undefined && approvalChoices.includes(choice as ApprovalChoice))
  if (choices.length === 0) choices = ['once']
  if (!choices.includes('deny')) choices = [...choices, 'deny']
  const params = request.params
  const text = (key: string) => str(field(params, key))
  // A folder or site card's one line of risk stands where a command's description does.
  const description = nonBlank(text('description')) ?? text('risk') ?? ''
  switch (text('kind')) {
    case 'access':
      return { id: request.id, sessionId, command: text('path') ?? text('command') ?? '', description, choices, kind: 'folder', readWrite: text('access') === 'read_write' }
    case 'network':
      return { id: request.id, sessionId, command: text('label') ?? text('host') ?? text('command') ?? '', description, choices, kind: 'site' }
    default:
      return { id: request.id, sessionId, command: text('command') ?? '', description, choices, kind: 'command' }
  }
}

/** The command shortened for one line of text. */
export function shortCommand(approval: Pick<ApprovalPrompt, 'command'>): string {
  const line = approval.command.split(/\r?\n/)[0] ?? approval.command
  const scalars = [...line]
  return scalars.length > 60 ? scalars.slice(0, 59).join('') + '…' : line
}


// MARK: - Clarify

export interface ClarifyQuestion {
  id: string
  text: string
  /** Suggested answers. You can always type your own instead. */
  choices: string[]
  /** Several of `choices` may be picked. */
  allowsMultiple: boolean
}

/** The Bot's clarify tool asking you one to five questions and waiting for the answers. */
export interface ClarifyPrompt {
  id: string
  sessionId: string
  questions: ClarifyQuestion[]
}

export function parseClarify(request: RequestLike): ClarifyPrompt | null {
  const sessionId = sessionOf(request)
  const raw = field(request.params, 'questions')
  if (request.method !== 'clarify' || sessionId === undefined || !Array.isArray(raw)) return null
  const questions = raw.flatMap((item): ClarifyQuestion[] => {
    const id = str(field(item, 'qid'))
    const text = str(field(item, 'question'))
    if (id === undefined || text === undefined) return []
    const choices = rows(field(item, 'choices'))
      .map(str)
      .filter((choice): choice is string => choice !== undefined)
    return [{ id, text, choices, allowsMultiple: field(item, 'multi_select') === true && choices.length > 0 }]
  })
  return questions.length === 0 ? null : { id: request.id, sessionId, questions }
}

/** The wire form of one answer: the text itself, or a JSON list for multi-select questions. */
export function encodeClarifyAnswer(picked: string[], question: ClarifyQuestion): string {
  return question.allowsMultiple ? JSON.stringify(picked) : (picked[0] ?? '')
}

/**
 * Your answers as your side of the conversation. The card goes once answered, so with several
 * questions each answer sits under its question; one answer reads as a plain reply.
 */
export function clarifySummary(prompt: ClarifyPrompt, picked: Record<string, string[]>): string {
  const answered = prompt.questions.flatMap((question) => {
    const words = nonBlank((picked[question.id] ?? []).join(', '))
    return words === undefined ? [] : [[question.text, words] as const]
  })
  if (prompt.questions.length <= 1) return answered[0]?.[1] ?? ''
  return answered.map(([question, answer]) => `${question}\n${answer}`).join('\n\n')
}

// MARK: - Secrets

export type SecretKind =
  /** A value the gateway saves as the environment variable `name`. `message` is its own wording, and `help` what the skill or the Bot says it is. */
  | { kind: 'secret'; name: string; message: string; help: string }
  /** Redacted by the gateway before it is sent. */
  | { kind: 'sudo'; command: string }

/** The gateway asking for something typed into a masked field. The answer goes straight back; nothing keeps a copy. */
export interface SecretPrompt {
  id: string
  sessionId: string
  prompt: SecretKind
}

export const secretMethods = new Set(['secret', 'sudo'])

export function parseSecret(request: RequestLike): SecretPrompt | null {
  const sessionId = sessionOf(request)
  if (sessionId === undefined) return null
  if (request.method === 'secret') {
    const name = str(field(request.params, 'env_var'))
    if (name === undefined) return null
    const help = trimmed(str(field(field(request.params, 'metadata'), 'help')) ?? '')
    return { id: request.id, sessionId, prompt: { kind: 'secret', name, message: str(field(request.params, 'prompt')) ?? '', help } }
  }
  if (request.method === 'sudo') return { id: request.id, sessionId, prompt: { kind: 'sudo', command: str(field(request.params, 'command')) ?? '' } }
  return null
}

/** What a waiting secret's alert says. */
export function secretAsk(prompt: SecretPrompt): string {
  return prompt.prompt.kind === 'secret' ? `Asks for ${prompt.prompt.name}` : 'Asks for the sudo password'
}

// MARK: - Vault

export type VaultKind =
  /** The master password that unlocks a password manager for this session. */
  | { kind: 'unlock'; backend: string; displayName: string }
  /** A login to save for the page the Bot is on, and fill at once. */
  | { kind: 'saveLogin'; origin: string; site: string }
  /** A one-time code you read from your phone, email or app. */
  | { kind: 'code'; site?: string; hint?: string }

/** The Bot needs something from you for the Hermes vault during a turn. The answer goes straight to the vault or the page; the Bot's model never sees it. */
export interface VaultPrompt {
  id: string
  sessionId: string
  prompt: VaultKind
}

/** Requests that always get an answer here. Any other answer than `skipped` or what you typed is taken for your answer. */
export const vaultMethods = new Set(['vault.unlock_prompt', 'vault.save_login', 'vault.code'])
/** How the gateway hears "skipped": each caller treats an empty value as declined. */
export const vaultSkipped = { value: '' }

export function parseVault(request: RequestLike): VaultPrompt | null {
  const sessionId = sessionOf(request)
  if (sessionId === undefined) return null
  const text = (key: string) => nonBlank(str(field(request.params, key)))
  switch (request.method) {
    case 'vault.unlock_prompt': {
      const backend = text('backend')
      return backend === undefined ? null : { id: request.id, sessionId, prompt: { kind: 'unlock', backend, displayName: text('display_name') ?? backend } }
    }
    case 'vault.save_login': {
      const origin = text('origin')
      return origin === undefined ? null : { id: request.id, sessionId, prompt: { kind: 'saveLogin', origin, site: text('site') ?? origin } }
    }
    case 'vault.code':
      return { id: request.id, sessionId, prompt: { kind: 'code', site: text('site'), hint: text('hint') } }
    default:
      return null
  }
}

/** The `value` the gateway expects, or `null` while something is missing: an empty value would mean you skipped. Logins go as JSON. */
export function vaultValue(prompt: VaultPrompt, secret: string, identifier?: string | null): string | null {
  switch (prompt.prompt.kind) {
    case 'unlock':
      return secret === '' ? null : secret
    case 'code':
      return nonBlank(trimmed(secret)) ?? null
    case 'saveLogin': {
      const id = nonBlank(trimmed(identifier ?? ''))
      if (secret === '' || id === undefined) return null
      return JSON.stringify({ identifier: id, password: secret })
    }
  }
}

/** What a notice calls the prompt once answered. Names the site or manager, never an answer. */
export function vaultSentNotice(prompt: VaultPrompt): string {
  const kind = prompt.prompt
  switch (kind.kind) {
    case 'unlock':
      return `You sent the master password for ${kind.displayName}`
    case 'saveLogin':
      return `You sent a login for ${kind.site}`
    case 'code':
      return kind.site === undefined ? 'You sent the code' : `You sent the code for ${kind.site}`
  }
}

export function vaultSkippedNotice(prompt: VaultPrompt): string {
  const kind = prompt.prompt
  switch (kind.kind) {
    case 'unlock':
      return `You kept ${kind.displayName} locked`
    case 'saveLogin':
      return `You didn’t save a login for ${kind.site}`
    case 'code':
      return 'You skipped the code'
  }
}

export function vaultTimedOutNotice(prompt: VaultPrompt): string {
  const kind = prompt.prompt
  switch (kind.kind) {
    case 'unlock':
      return `Nobody answered in time, so ${kind.displayName} stayed locked.`
    case 'saveLogin':
      return `Nobody answered in time, so no login was saved for ${kind.site}.`
    case 'code':
      return 'Nobody entered the code in time.'
  }
}

/**
 * Which requests a chat waits on you for, as a key that changes when any is answered: the tab's
 * title and the app badge count each one, so one answered while another waits changes them though
 * the chat still needs you.
 */
export function waitingRequestsKey(thread: {
  approvals: readonly unknown[]
  questions: readonly unknown[]
  secrets: readonly unknown[]
  vaultPrompts: readonly unknown[]
  connection: { request: { id: string } } | null
  computerAsk: { id: string } | null
}): string {
  return [thread.approvals.length, thread.questions.length, thread.secrets.length, thread.vaultPrompts.length, thread.connection?.request.id ?? '', thread.computerAsk?.id ?? ''].join(',')
}
