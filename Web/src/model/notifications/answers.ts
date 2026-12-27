/**
 * Port of HermesKit/Push/NotificationActions.swift, ChatThread+Notifications.swift and
 * AppModel+NotificationActions.swift: answering a Bot from its notification, without opening the
 * chat. Allow once and Don't allow on an approval, and a question's choices, as the notification's
 * buttons where the browser has them (`Notification.maxActions`: Chromium shows 2, Safari and
 * Firefox none). sw.js offers them and hands the one you pick to a tab of this site, opening one
 * if none is; the tab answers in the chat, as the card there would.
 *
 * Browsers have no typed reply on a notification (nothing like the apps' text field), so there Reply
 * on a message and a question's typed answer open the chat instead. Usual Bot Desktop's have one, and
 * the phone's (`Mobile/src/work.ts`, `answers.ts`).
 *
 * A request the chat doesn't show is never answered: the gateway settles a request on any answer,
 * for every app (canonical-protocol.md › Never answer a request the app doesn't show).
 */
import type { AppModel } from '@/model/AppModel'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { ApprovalChoice } from '@/model/chat/prompts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { RoomThread } from '@/model/rooms/RoomThread'

/** What a notification can answer, as the plugin's push carries it (`ask`) and the page's own alerts set it. */
export type NotificationAsk = { kind: 'approval'; allows_once: boolean } | { kind: 'question'; choices: string[] }

/** What you picked on a notification. */
export type NotificationResponse =
  /** Allow once or Don't allow, on the approval `prompt`. */
  | { kind: 'approve'; prompt: string; choice: Extract<ApprovalChoice, 'once' | 'deny'> }
  /** The choice at `index` of the question `prompt`, as its button said (`shown`). */
  | { kind: 'pick'; prompt: string; index: number; shown: string | null }
  /** A typed answer to the question `prompt`. */
  | { kind: 'answer'; prompt: string; text: string }
  /** A typed message into the chat. */
  | { kind: 'reply'; text: string }

export type NotificationOutcome = { kind: 'done' } | { kind: 'settled' } | { kind: 'failed'; reason: string }

/** A question's choices show as buttons only when there are this many or fewer, each cut to `maxChoiceLength`. sw.js has the same. */
export const maxChoices = 4
export const maxChoiceLength = 40

const offline = 'Usual Bot isn’t connected to your gateway right now. Open the chat to answer once it is.'
const failed = (reason: string): NotificationOutcome => ({ kind: 'failed', reason })
const questionChanged = failed('The question changed. Open the chat to answer it.')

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
  const text = typeof fields.text === 'string' ? fields.text.trim() : ''
  if (fields.kind === 'reply') return text === '' ? null : { kind: 'reply', text }
  if (typeof fields.prompt !== 'string' || !fields.prompt) return null
  if (fields.kind === 'answer') return text === '' ? null : { kind: 'answer', prompt: fields.prompt, text }
  if (fields.kind === 'approve' && (fields.choice === 'once' || fields.choice === 'deny')) return { kind: 'approve', prompt: fields.prompt, choice: fields.choice }
  if (fields.kind === 'pick' && Number.isInteger(fields.index) && (fields.index as number) >= 0) {
    return { kind: 'pick', prompt: fields.prompt, index: fields.index as number, shown: typeof fields.shown === 'string' ? fields.shown : null }
  }
  return null
}

/** What a notification's field takes, where it has one: a question's typed answer, or a reply to a message. */
export type TypedAnswer = 'answer' | 'reply'

/** The field a notification about `alert` has, if any. */
export function typedAnswer(kind: string, ask: NotificationAsk | null): TypedAnswer | null {
  return kind === 'message' ? 'reply' : ask?.kind === 'question' ? 'answer' : null
}

/** What was picked or typed on the app's notification carrying `data` (sw.js's `responseFor` for a browser's). */
export function responseOn(data: { prompt?: string | null; ask?: NotificationAsk | null }, picked: { action?: string; text?: string }): NotificationResponse | null {
  const { prompt, ask } = data
  if (picked.text !== undefined) return parseResponse(ask?.kind === 'question' ? { kind: 'answer', prompt, text: picked.text } : { kind: 'reply', text: picked.text })
  if (ask?.kind === 'approval') return parseResponse({ kind: 'approve', prompt, choice: picked.action === 'allow' ? 'once' : picked.action })
  const index = Number(/^choice\.(\d+)$/.exec(picked.action ?? '')?.[1] ?? -1)
  return ask?.kind === 'question' ? parseResponse({ kind: 'pick', prompt, index, shown: ask.choices[index] }) : null
}

/** Whether `thread` shows the request `response` answers. A reply waits on nothing. */
function isWaiting(thread: ChatThread, response: NotificationResponse): boolean {
  if (response.kind === 'reply') return true
  return response.kind === 'approve' ? thread.approvals.some((item) => item.id === response.prompt) : thread.questions.some((item) => item.id === response.prompt)
}

/** Answers in `thread`, if it still shows the request: one it doesn't is settled. */
export function answerInThread(thread: ChatThread, response: Exclude<NotificationResponse, { kind: 'reply' }>): NotificationOutcome {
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
  if (response.kind === 'answer') {
    if (!question) return questionChanged
    if (!thread.answersGo) return failed(offline)
    // Several may be picked: a typed answer goes as the one pick, as the card sends it.
    thread.answerQuestion(prompt, { [question.id]: [response.text] })
    return { kind: 'done' }
  }
  // A question that changed since doesn't take an answer meant for another.
  const choice = question && !question.allowsMultiple ? question.choices[response.index] : undefined
  if (!question || choice === undefined || (response.shown !== null && choice !== response.shown)) return questionChanged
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
const unconfirmed = failed('The gateway didn’t confirm it in time. Open the chat to see whether it went.')

/** Sends `text` as a message typed in the chat would go, and waits to hear that it went. */
async function reply(thread: ChatThread, text: string, deadline: number, pollMs: number): Promise<NotificationOutcome> {
  // A command, a word to a reply that's running, or the demo: the chat's own way, which says there how it went.
  if (thread.isDemo || text.startsWith('/') || thread.state.isRunning) {
    thread.send(text)
    return { kind: 'done' }
  }
  const id = thread.sendWhenAble(text)
  while (Date.now() < deadline) {
    const item = thread.outbox.find((message) => message.id === id)
    if (!item) return { kind: 'done' }
    const status = thread.outboxStatus(item)
    if (status?.kind === 'notSent') return failed(status.reason)
    if (status?.kind === 'waitingBehind') return failed('An earlier message in the chat didn’t go, and this one waits behind it.')
    await sleep(pollMs)
  }
  return unconfirmed
}

async function replyInRoom(room: RoomThread, text: string, deadline: number): Promise<NotificationOutcome> {
  const went = await Promise.race([room.post(text), sleep(deadline - Date.now()).then(() => null)])
  return went === null ? unconfirmed : went ? { kind: 'done' } : failed('The gateway didn’t take it. The room says why.')
}

/** A reply that never reached the chat waits in its message box, so it isn't lost. */
function keepUnsent(model: GatewayModel, chat: string, text: string) {
  model.drafts.append(chat, text)
  // Now: the page may go away before a later write.
  model.drafts.save()
}

/** Loads the chat if it must, then answers there (`AppModel.answerWhenLoaded`). */
export async function answerWhenLoaded(model: GatewayModel, chat: string, response: NotificationResponse, timing: AnswerTiming = answerTiming): Promise<NotificationOutcome> {
  const deadline = Date.now() + timing.limitMs
  let loadedAt: number | null = null
  while (Date.now() < deadline) {
    const contact = model.contact(chat)
    if (contact?.kind === 'room') {
      // A room's notification carries no request to answer, only Reply.
      if (response.kind !== 'reply') return failed('Open the room to answer.')
      const room = model.room(contact.id)
      if (room?.canSend) return replyInRoom(room, response.text, deadline)
    } else if (contact) {
      const thread = model.thread(contact)
      if ((model.onlineLink || model.isDemo) && thread.canSend) {
        loadedAt ??= Date.now()
        if (response.kind === 'reply') {
          if (thread.questions.length === 0) return reply(thread, response.text, deadline, timing.pollMs)
          // It would answer a question you haven't seen, as the message box does.
          keepUnsent(model, chat, response.text)
          return failed(`${contact.name} is waiting on a question. Your message is in its message box.`)
        }
        if (isWaiting(thread, response) || Date.now() >= loadedAt + timing.graceMs) return answerInThread(thread, response)
      } else if (!thread.isOpening) {
        model.openThread(contact)
      }
    }
    await sleep(timing.pollMs)
  }
  if (response.kind !== 'reply') return failed(offline)
  const late = 'Couldn’t reach your gateway in time.'
  // A Bot's chat that's reconnecting keeps it, and sends it once it's back.
  if (model.existingThread(chat)?.holdForLater(response.text)) return failed(`${late} It’s queued and sends once you’re connected.`)
  keepUnsent(model, chat, response.text)
  return failed(`${late} Your message is in the chat’s message box.`)
}

/** What the tab says about how an answer went, as a notification that opens the chat; `null` when it went. */
export function outcomeWords(outcome: NotificationOutcome, name: string | null, isReply = false): { title: string; body: string } | null {
  if (outcome.kind === 'done') return null
  if (outcome.kind === 'settled') {
    return {
      title: 'Already answered',
      body: `${name ?? 'The Bot'} isn’t waiting on this any more. Your answer wasn’t sent.`
    }
  }
  return { title: `Your ${isReply ? 'message' : 'answer'} to ${name ?? 'the Bot'} didn’t send`, body: outcome.reason }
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
