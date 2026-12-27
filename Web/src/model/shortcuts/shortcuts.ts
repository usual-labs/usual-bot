/**
 * Port of HermesKit/Stores/AppModel+Shortcuts.swift: what Siri and Shortcuts do in the app. They run
 * with no window, so each waits for the connection first, and follows the message box's rules: a
 * message sent while a reply runs joins the queue.
 *
 * What was chosen in a shortcut names its gateway: the same Bot ID is another Bot on the other one.
 */
import type { ChatThread } from '@/model/chat/ChatThread'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { profileFeatures } from '@/model/profile/ProfileFeatures'

/** Why a shortcut couldn't do what it was asked, in words for the person who asked. */
export class ShortcutProblem extends Error {}

export const shortcutWords = {
  signedOut: 'Usual Bot isn’t signed in. Open it and sign in, then try again.',
  offline: (reason: string) => `Usual Bot couldn’t reach your gateway, so nothing was sent. ${reason}`,
  noSuchChat: 'That Bot or room isn’t on this gateway any more. Choose another one.',
  notABot: (name: string) => `${name} is a room. Choose a Bot for this.`,
  chatUnavailable: (name: string, reason: string) => `The chat with ${name} couldn’t open, so nothing was sent. ${reason}`,
  emptyMessage: 'There’s nothing to send. Add some words and try again.',
  stillReplying: (name: string) => `${name} is still replying. The answer will be in your chat with ${name}.`,
  noReply: (name: string, reason: string | null) => (reason ? `${name} didn’t answer: ${reason}` : `${name} finished without writing an answer. Open the chat to see what it did.`),
  noSuchRoutine: 'That routine isn’t on this gateway any more. Choose another one.',
  otherGateway: (name: string | null) => (name === null ? 'That gateway isn’t signed in on this device. Choose again in the shortcut.' : `That’s on your other gateway, ${name}. Switch to it, then try again. Nothing was sent.`),
  behindUnsent: 'Queued behind a message that didn’t send. Open the chat to send both.',
  locked: 'Usual Bot is locked. Unlock it, then try again.'
}

/** How long a shortcut waits for the gateway and then the chat before giving up. */
const connectMs = 15_000
const lookEveryMs = 250

/** The app as a shortcut needs it (`AppModel`). */
export interface ShortcutApp {
  active: GatewayModel | null
  signedIn: ReadonlyArray<{ id: string; name: string }>
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Refuses what was chosen on a gateway other than the one in use. `null` is taken as the one in use. */
export function shortcutGateway(app: ShortcutApp, gatewayId: string | null): GatewayModel {
  const { active } = app
  if (!active) throw new ShortcutProblem(shortcutWords.signedOut)
  if (gatewayId !== null && gatewayId !== active.id) throw new ShortcutProblem(shortcutWords.otherGateway(app.signedIn.find(({ id }) => id === gatewayId)?.name ?? null))
  return active
}

async function connected(gateway: GatewayModel, deadline: number) {
  while (!gateway.isDemo && !gateway.onlineLink) {
    if (Date.now() >= deadline) {
      const { linkState } = gateway
      throw new ShortcutProblem(shortcutWords.offline(linkState.hasNetwork ? (linkState.problem ?? 'The gateway didn’t answer in time.') : 'This device has no network connection.'))
    }
    await pause(lookEveryMs)
  }
}

/** Finds `id` and opens its chat, waiting until it takes messages. */
async function opened(gateway: GatewayModel, id: string, deadline: number): Promise<Contact> {
  await connected(gateway, deadline)
  const contact = gateway.contact(gateway.currentId(id))
  if (!contact) throw new ShortcutProblem(shortcutWords.noSuchChat)
  const unavailable = (reason: string) => new ShortcutProblem(shortcutWords.chatUnavailable(contact.name, reason))
  while (Date.now() < deadline) {
    if (contact.kind === 'agent') {
      const thread = gateway.thread(contact)
      if (thread.canSend) return contact
      if (thread.phase === 'failed') throw unavailable(thread.failure ?? '')
      if (thread.needsOpening) gateway.openThread(contact)
    } else {
      const room = gateway.room(contact.id)
      if (room?.canSend) return contact
      if (room && !room.driverRunning) throw unavailable('The gateway’s room service isn’t running, so Bots won’t answer.')
      if (room?.phase === 'failed') throw unavailable(room.failure ?? '')
    }
    await connected(gateway, deadline)
    await pause(lookEveryMs)
  }
  throw unavailable('It didn’t open in time.')
}

/**
 * How a shortcut's message went out: `queued` behind a running reply, or `behindUnsent`, a message
 * written earlier that hasn't sent, and goes after it.
 */
export type ShortcutDelivery = 'sent' | 'queued' | 'behindUnsent'

/** Whether `text` waits in the chat's outbox behind a message that hasn't sent: it goes once that one does, which may need you (Retry). */
export function isBehindUnsent(text: string, queue: readonly QueuedMessage[]): boolean {
  return queue.some((message) => message.text === text && message.outbox !== undefined)
}

function put(thread: ChatThread, text: string) {
  if (thread.canQueue) thread.enqueue(text)
  else thread.send(text)
}

function words(text: string): string {
  const trimmed = text.trim()
  if (trimmed === '') throw new ShortcutProblem(shortcutWords.emptyMessage)
  return trimmed
}

/** Sends `text` to a Bot or room, as the message box would. */
export async function sendFromShortcut(app: ShortcutApp, ask: { text: string; chat: string; gateway: string | null }, withinMs = connectMs): Promise<{ name: string; delivery: ShortcutDelivery }> {
  const text = words(ask.text)
  const gateway = shortcutGateway(app, ask.gateway)
  const contact = await opened(gateway, ask.chat, Date.now() + withinMs)
  const { name } = contact
  if (contact.kind !== 'agent') {
    if (!(await gateway.room(contact.id)?.post(text))) throw new ShortcutProblem(shortcutWords.chatUnavailable(name, 'It’s back in the message box.'))
    return { name, delivery: 'sent' }
  }
  const thread = gateway.thread(contact)
  const queued = thread.canQueue
  put(thread, text)
  return { name, delivery: isBehindUnsent(text, thread.queue) ? 'behindUnsent' : queued ? 'queued' : 'sent' }
}

/** Sends `text` to a Bot and waits for its answer. `withinMs` covers it all, connecting and opening the chat too: Shortcuts gives an action so long. */
export async function askFromShortcut(app: ShortcutApp, ask: { text: string; chat: string; gateway: string | null; advanced: boolean }, withinMs: number): Promise<string> {
  const deadline = Date.now() + withinMs
  const text = words(ask.text)
  const gateway = shortcutGateway(app, ask.gateway)
  const contact = await opened(gateway, ask.chat, deadline)
  if (contact.kind !== 'agent') throw new ShortcutProblem(shortcutWords.notABot(contact.name))
  const thread = gateway.thread(contact)
  const { items } = thread.state
  const since: AskedAt = { lastId: items[items.length - 1]?.id ?? null, at: Date.now() }
  put(thread, text)
  while (Date.now() < deadline) {
    // Behind one that didn't send: no answer comes until you deal with it.
    if (isBehindUnsent(text, thread.queue) && thread.queue.some(({ outbox }) => outbox === 'failed')) throw new ShortcutProblem(shortcutWords.behindUnsent)
    const answer = answerTo(text, since, thread.state.items, thread.state.isRunning || thread.queue.some((message) => message.text === text), ask.advanced)
    if (answer.kind === 'answered') return answer.text
    if (answer.kind === 'none') throw new ShortcutProblem(shortcutWords.noReply(contact.name, answer.notice))
    await pause(lookEveryMs)
  }
  throw new ShortcutProblem(shortcutWords.stillReplying(contact.name))
}

/** Where the chat stood as a shortcut asked, so an earlier message with the same words isn't taken for this one. */
export interface AskedAt {
  lastId: number | null
  at: number
}

/** Said after the ask: a later item, or, as a reloaded chat numbers its items afresh, one dated since. */
const isNewer = (item: TranscriptItem, since: AskedAt) => since.lastId === null || item.id > since.lastId || (item.date ?? 0) >= since.at - 60_000

export type ShortcutAnswer =
  | { kind: 'waiting' }
  | { kind: 'answered'; text: string }
  /** The turn ended with no words; a notice may say why (an error, a stop). */
  | { kind: 'none'; notice: string | null }

/** What came back to `sent`: the Bot's words after your latest message with that text, once nothing runs. Tool steps, notices and the like aren't part of the answer. */
export function answerTo(sent: string, since: AskedAt, items: readonly TranscriptItem[], isRunning: boolean, advanced: boolean): ShortcutAnswer {
  if (isRunning) return { kind: 'waiting' }
  const asked = items.findLastIndex((item) => {
    if (item.content.kind !== 'user' || !isNewer(item, since)) return false
    const said = item.content.text.trim()
    return said === sent || said.startsWith(`${sent}\n`)
  })
  if (asked < 0) return { kind: 'waiting' }
  const replies: string[] = []
  let notice: string | null = null
  for (const { content } of items.slice(asked + 1)) {
    if (content.kind === 'assistant' && content.text.trim() !== '') replies.push(content.text)
    else if (content.kind === 'notice') notice = content.text
    else if (content.kind === 'viewNotice') notice = advanced ? content.advanced : content.simple
  }
  return replies.length > 0 ? { kind: 'answered', text: replies.join('\n\n') } : { kind: 'none', notice }
}

// MARK: - Routines

export interface ShortcutRoutine {
  id: string
  name: string
  bot: string
  botName: string
}

/** Every Bot's routines, read from the gateway, for choosing one in Shortcuts. */
export async function routinesForShortcut(app: ShortcutApp, withinMs = connectMs): Promise<ShortcutRoutine[]> {
  const gateway = shortcutGateway(app, null)
  await connected(gateway, Date.now() + withinMs)
  const bots = gateway.orderedContacts.filter(({ kind }) => kind === 'agent')
  const features = profileFeatures(gateway)
  await Promise.all(bots.map((bot) => features.routines(bot).refresh()))
  return bots.flatMap((bot) => features.routines(bot).routines.map(({ id, name }) => ({ id, name, bot: bot.id, botName: bot.name })))
}

/**
 * Starts a routine now, as Run Now does. The gateway answers only when the run ends, which can take
 * minutes, so this waits a few seconds for a quick refusal and then leaves it running. Answers with
 * the routine's name.
 */
export async function runRoutineFromShortcut(app: ShortcutApp, ask: { routine: string; chat: string; gateway: string | null }, withinMs = connectMs, refusalMs = 3_000): Promise<string> {
  const gateway = shortcutGateway(app, ask.gateway)
  // Offline it would only claim to have started it: say why instead.
  await connected(gateway, Date.now() + withinMs)
  const bot = gateway.contact(gateway.currentId(ask.chat))
  if (!bot) throw new ShortcutProblem(shortcutWords.noSuchChat)
  const list = profileFeatures(gateway).routines(bot)
  const find = () => list.routines.find(({ id }) => id === ask.routine)
  if (!find()) await list.refresh()
  const routine = find()
  if (!routine) throw new ShortcutProblem(shortcutWords.noSuchRoutine)
  list.runNow(routine)
  const deadline = Date.now() + refusalMs
  while (Date.now() < deadline && list.running.has(routine.id)) await pause(lookEveryMs)
  const outcome = list.outcomes.get(routine.id)
  if (outcome && !outcome.succeeded) throw new ShortcutProblem(outcome.message)
  return routine.name
}
