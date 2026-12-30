/**
 * Answers typed on a Bot's notification, sent with no screen open: iOS starts the app in the
 * background for one and gives it about 30 seconds. An answer is kept on the phone before anything
 * goes, as iOS may stop the app at any moment, so one that doesn't go now goes the next time the
 * app is open, and never twice (`threadOutbox.ts`).
 */
import type { ChatThread } from '@/model/chat/ChatThread'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { notAnswerable } from '@/model/notifications/answers'
import { watch } from '@/model/watch/watch'
import { native, type TypedAnswer } from '../modules/notification-answers'
import { runningApp } from './brain'
import { sendInRoom } from './outside/rooms'
import { noteMessaged } from './outside/suggestions'
import { until } from './outside/until'

/** When this code began to run, near enough. */
const codeAt = Date.now()
/** From when it was typed; the native side gives up at 26 s. */
const limitMs = 22_000
/** An app that just started is still reading its saved chats. */
const restoreMs = 3_000
const pollMs = 25

/** When each thing had happened, for the log. */
interface AnswerSteps {
  /** The app's code was running. */
  code?: number
  /** The answer was kept on this phone. */
  kept?: number
  connected?: number
  /** The chat was ready to send in. */
  ready?: number
  /** The gateway had the answer. */
  taken?: number
}

/** `isQueued`: the Bot was replying, so it's next. `kept` goes the next time the app is open. */
export type AnswerOutcome = { kind: 'sent'; isQueued?: boolean } | { kind: 'kept' } | { kind: 'failed'; reason: string }

/** Takes the answers that wait now, and those to come. */
export function hearAnswers() {
  if (!native) return
  native.addListener('onAnswer', () => void takeAnswers())
  void takeAnswers()
}

async function takeAnswers() {
  for (let typed = await native!.take(); typed; typed = await native!.take()) void answer(typed)
}

async function answer(typed: TypedAnswer) {
  const steps: AnswerSteps = { code: Math.max(codeAt, typed.at) }
  const outcome = await sendAnswer(typed, steps).catch((error: unknown): AnswerOutcome => ({ kind: 'failed', reason: error instanceof Error ? error.message : String(error) }))
  watch('answer.done', { how: outcome.kind, ...Object.fromEntries(Object.entries(steps).map(([step, at]) => [`${step}_ms`, at - typed.at])) })
  await native!.finish(typed.id, problemWords(outcome, typed.name))
}

/** Sends it as a message in the Bot's chat, and notes when each thing had happened in `steps`. */
export async function sendAnswer(typed: TypedAnswer, steps: AnswerSteps): Promise<AnswerOutcome> {
  const deadline = typed.at + limitMs
  const text = typed.text.trim()
  if (text === '') return { kind: 'failed', reason: 'It was empty.' }
  const app = await runningApp()
  const refusal = notAnswerable(app, typed.gateway)
  if (refusal) return { kind: 'failed', reason: refusal }
  const gateway = app.active!
  if (text.startsWith('/')) {
    const draft = gateway.drafts.text(typed.chat)
    gateway.drafts.setText(typed.chat, draft === '' ? text : `${draft}\n\n${text}`)
    gateway.drafts.save()
    return { kind: 'failed', reason: 'Commands go from the chat, so this one is in its message box.' }
  }
  const isRoom = typed.chat.startsWith('room:')
  const outcome = isRoom ? await sendInRoom(gateway, typed.chat, text, [], deadline) : await gateway.answerFirst(typed.chat, () => sendIn(gateway, typed.chat, text, deadline, steps))
  gateway.saveNow()
  if (outcome.kind !== 'failed') void noteMessaged(gateway, typed.chat)
  return outcome
}

async function sendIn(gateway: GatewayModel, chat: string, text: string, deadline: number, steps: AnswerSteps): Promise<AnswerOutcome> {
  await until(() => gateway.contact(chat) !== undefined, Math.min(deadline, Date.now() + restoreMs), pollMs)
  const thread = gateway.thread(chat)
  const id = thread.sendWhenAble(text)
  steps.kept = Date.now()
  // The connection from before the phone put the app to sleep may be dead. A first one is under way.
  if (gateway.link?.status !== 'connecting') gateway.link?.check?.(true)
  let outcome: AnswerOutcome | null = null
  await until(() => {
    const contact = gateway.contact(chat)
    if (gateway.onlineLink) steps.connected ??= Date.now()
    if (gateway.onlineLink && thread.canSend) steps.ready ??= Date.now()
    else if (gateway.onlineLink && contact && !thread.isOpening) gateway.openThread(contact)
    outcome = howItWent(thread, id, text)
    return outcome !== null
  }, deadline, pollMs)
  if (outcome === null) return { kind: 'kept' }
  steps.taken = Date.now()
  return outcome
}

/** `null` while it still waits or is on its way. */
function howItWent(thread: ChatThread, id: string, text: string): AnswerOutcome | null {
  const message = thread.outbox.find((item) => item.id === id)
  if (!message) return { kind: 'sent', isQueued: thread.queuedOnGateway.some((item) => item.text === text) }
  const status = thread.outboxStatus(message)
  if (status?.kind === 'notSent') return { kind: 'failed', reason: status.reason }
  if (status?.kind === 'waitingBehind') return { kind: 'failed', reason: 'An earlier message in the chat didn’t go, and this one waits behind it.' }
  return null
}

/** Nothing when it went, as with any message. */
function problemWords(outcome: AnswerOutcome, name: string): { title: string; body: string } | null {
  if (outcome.kind === 'sent') return null
  if (outcome.kind === 'kept') return { title: `Your answer to ${name} is waiting`, body: 'Usual Bot couldn’t reach your gateway in time. It goes when you next open the app.' }
  return { title: `Your answer to ${name} didn’t send`, body: outcome.reason }
}
