/**
 * Port of HermesKit/Push/NotificationActions.swift, ChatThread+Notifications.swift and
 * AppModel+NotificationActions.swift: answering a Bot from its notification, without opening the
 * chat. Allow once and Don't allow on an approval, and a question's choices, as the notification's
 * buttons where the browser has them (`Notification.maxActions`: Chromium shows 2, Safari and
 * Firefox none). sw.js offers them and hands the one you pick to a tab of this site, opening one
 * if none is; the tab answers in the chat, as the card there would.
 *
 * Browsers have no typed reply on a notification (nothing like the apps' text field), so Reply on
 * a message and a question's typed answer open the chat instead. The phone's app has both
 * (`Mobile/src/work.ts`, `answers.ts`).
 *
 * A request the chat doesn't show is never answered: the gateway settles a request on any answer,
 * for every app (canonical-protocol.md › Never answer a request the app doesn't show).
 */
import type { AppModel } from '@/model/AppModel'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { ApprovalChoice } from '@/model/chat/prompts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** What a notification can answer, as the plugin's push carries it (`ask`) and the page's own alerts set it. */
export type NotificationAsk = { kind: 'approval'; allows_once: boolean } | { kind: 'question'; choices: string[] }

/** What you picked on a notification. */
export type NotificationResponse =
  /** Allow once or Don't allow, on the approval `prompt`. */
  | { kind: 'approve'; prompt: string; choice: Extract<ApprovalChoice, 'once' | 'deny'> }
  /** The choice at `index` of the question `prompt`, as its button said (`shown`). */
  | { kind: 'pick'; prompt: string; index: number; shown: string | null }
  /** An answer of your own to the question `prompt`, where a notification takes words. */
  | { kind: 'write'; prompt: string; text: string }

export type NotificationOutcome = { kind: 'done' } | { kind: 'settled' } | { kind: 'failed'; reason: string }

/** A question's choices show as buttons only when there are this many or fewer, each cut to `maxChoiceLength`. sw.js has the same. */
export const maxChoices = 4
export const maxChoiceLength = 40

const offline = 'Usual Bot isn’t connected to your gateway right now. Open the chat to answer once it is.'
const failed = (reason: string): NotificationOutcome => ({ kind: 'failed', reason })

/** The choices a question can show as buttons: none when they don't fit or several may be picked. */
export function buttons(choices: string[], allowsMultiple: boolean): string[] {
  return !allowsMultiple && choices.length >= 1 && choices.length <= maxChoices ? choices : []
}

/** How many buttons this browser's notifications show: Chromium 2, Safari and Firefox none. */
export function maxActions(): number {
  const max = typeof Notification === 'undefined' ? 0 : (Notification as unknown as { maxActions?: number }).maxActions
  return typeof max === 'number' && max > 0 ? max : 0
}

/** A choice as its button shows it: one line, cut with "…" when long. */
export function choiceTitle(choice: string): string {
  const line = Array.from(choice.split(/\r\n|\r|\n/).join(' '))
  return line.length <= maxChoiceLength ? line.join('') : `${line.slice(0, maxChoiceLength - 1).join('')}…`
}

export interface NotificationAction {
  action: string
  title: string
}

/**
 * The buttons a notification asking `ask` shows, for the page's own notifications (sw.js's
 * `actionsFor` for pushed ones): Allow once and Don't allow, or a question's choices. A question
 * shows all its choices or none, so a button never hides that there were others.
 */
export function actionsFor(ask: NotificationAsk | null, max: number): NotificationAction[] {
  if (!ask || !max) return []
  if (ask.kind === 'approval') {
    const deny = { action: 'deny', title: 'Don’t Allow' }
    return (ask.allows_once ? [{ action: 'allow', title: 'Allow Once' }, deny] : [deny]).slice(0, max)
  }
  if (!ask.choices.length || ask.choices.length > Math.min(max, maxChoices)) return []
  return ask.choices.map((choice, index) => ({ action: `choice.${index}`, title: choiceTitle(choice) }))
}

/** What the page's own notification about request `id` in `thread` can answer, or `null` (a secret, several questions). */
export function askFor(thread: ChatThread, id: string): NotificationAsk | null {
  const approval = thread.approvals.find((item) => item.id === id)
  if (approval) return { kind: 'approval', allows_once: approval.choices.includes('once') }
  const prompt = thread.questions.find((item) => item.id === id)
  if (!prompt || prompt.questions.length !== 1) return null
  const [question] = prompt.questions
  return { kind: 'question', choices: buttons(question.choices, question.allowsMultiple) }
}

/** A response as sw.js passes it on, checked: it crossed from another context. */
export function parseResponse(value: unknown): NotificationResponse | null {
  if (!value || typeof value !== 'object') return null
  const fields = value as Record<string, unknown>
  if (typeof fields.prompt !== 'string' || !fields.prompt) return null
  if (fields.kind === 'approve' && (fields.choice === 'once' || fields.choice === 'deny')) return { kind: 'approve', prompt: fields.prompt, choice: fields.choice }
  if (fields.kind === 'pick' && Number.isInteger(fields.index) && (fields.index as number) >= 0) {
    return { kind: 'pick', prompt: fields.prompt, index: fields.index as number, shown: typeof fields.shown === 'string' ? fields.shown : null }
  }
  if (fields.kind === 'write' && typeof fields.text === 'string' && fields.text.trim()) return { kind: 'write', prompt: fields.prompt, text: fields.text.trim() }
  return null
}

/** Whether `thread` shows the request `response` answers. */
function isWaiting(thread: ChatThread, response: NotificationResponse): boolean {
  return response.kind === 'approve' ? thread.approvals.some((item) => item.id === response.prompt) : thread.questions.some((item) => item.id === response.prompt)
}

/** Answers in `thread`, if it still shows the request: one it doesn't is settled. */
export function answerInThread(thread: ChatThread, response: NotificationResponse): NotificationOutcome {
  if (response.kind === 'approve') {
    const approval = thread.approvals.find((item) => item.id === response.prompt)
    if (!approval) return { kind: 'settled' }
    // Deny is always possible.
    if (response.choice !== 'deny' && !approval.choices.includes(response.choice)) return failed('This approval doesn’t offer that. Open the chat to answer it.')
    if (!thread.answersGo) return failed(offline)
    thread.answerApproval(approval, response.choice)
    return { kind: 'done' }
  }
  const prompt = thread.questions.find((item) => item.id === response.prompt)
  if (!prompt) return { kind: 'settled' }
  const question = prompt.questions.length === 1 ? prompt.questions[0] : null
  if (response.kind === 'write' && question) {
    if (!thread.answersGo) return failed(offline)
    thread.answerQuestion(prompt, { [question.id]: [response.text] })
    return { kind: 'done' }
  }
  // A question that changed since doesn't take an answer meant for another.
  const choice = response.kind === 'pick' && question && !question.allowsMultiple ? question.choices[response.index] : undefined
  if (response.kind !== 'pick' || !question || choice === undefined || (response.shown !== null && choice !== response.shown)) return failed('The question changed. Open the chat to answer it.')
  if (!thread.answersGo) return failed(offline)
  thread.answerQuestion(prompt, { [question.id]: [choice] })
  return { kind: 'done' }
}

/** Why a notification from `gatewayId` can't be answered in this tab, or `null` when it can. Answering on another gateway would switch the tab to it, which you didn't ask for. */
export function notAnswerable(app: Pick<AppModel, 'active' | 'gateways' | 'signedIn' | 'isDemo'>, gatewayId: string | null): string | null {
  if (gatewayId !== null) {
    if (!app.isDemo && !app.signedIn.some((gateway) => gateway.id === gatewayId)) return 'You’ve signed out of the gateway it’s from.'
    if (app.active?.id !== gatewayId) return 'It’s from your other gateway. Open it to answer.'
  } else if (app.gateways.length > 1) {
    // An older plugin's: it doesn't say which gateway's `default` it means.
    return 'It doesn’t say which gateway it’s from. Open Usual Bot to answer.'
  }
  return app.active ? null : 'You’re signed out. Sign in to answer.'
}

export interface AnswerTiming {
  /** How long to try before giving up, as the apps' background time. */
  limitMs: number
  /** How long a loaded chat waits for a request it doesn't show yet: one asked just before the notification can still be on its way. */
  graceMs: number
  pollMs: number
}

export const answerTiming: AnswerTiming = { limitMs: 20_000, graceMs: 2_000, pollMs: 200 }

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Loads the chat if it must, then answers there (`AppModel.answerWhenLoaded`). */
export async function answerWhenLoaded(model: GatewayModel, chat: string, response: NotificationResponse, timing: AnswerTiming = answerTiming): Promise<NotificationOutcome> {
  const deadline = Date.now() + timing.limitMs
  let loadedAt: number | null = null
  while (Date.now() < deadline) {
    const contact = model.contact(chat)
    if (contact?.kind === 'room') return failed('Open the room to answer.')
    if (contact) {
      const thread = model.thread(contact)
      if ((model.onlineLink || model.isDemo) && thread.canSend) {
        loadedAt ??= Date.now()
        if (isWaiting(thread, response) || Date.now() >= loadedAt + timing.graceMs) return answerInThread(thread, response)
      } else if (!thread.isOpening) {
        model.openThread(contact)
      }
    }
    await sleep(timing.pollMs)
  }
  return failed(offline)
}

/** What the tab says about how an answer went, as a notification that opens the chat; `null` when it went. */
export function outcomeWords(outcome: NotificationOutcome, name: string | null): { title: string; body: string } | null {
  if (outcome.kind === 'done') return null
  if (outcome.kind === 'settled') {
    return {
      title: 'Already answered',
      body: `${name ?? 'The Bot'} isn’t waiting on this any more. Your answer wasn’t sent.`
    }
  }
  return { title: `Your answer to ${name ?? 'the Bot'} didn’t send`, body: outcome.reason }
}

/** An answer sw.js kept for a tab it opened, read once (`usualbot-state` cache). */
export interface PendingAnswer {
  gateway: string | null
  chat: string
  response: NotificationResponse
  /** When it was picked; an old one is dropped. */
  at: number
}

/** How long an answer waits for the tab sw.js opened. */
export const pendingAnswerMs = 60_000

export function parsePendingAnswer(value: unknown, now = Date.now()): PendingAnswer | null {
  if (!value || typeof value !== 'object') return null
  const fields = value as Record<string, unknown>
  const response = parseResponse(fields.response)
  if (!response || typeof fields.chat !== 'string' || typeof fields.at !== 'number' || now - fields.at > pendingAnswerMs || fields.at > now + 5_000) return null
  return { gateway: typeof fields.gateway === 'string' ? fields.gateway : null, chat: fields.chat, response, at: fields.at }
}
