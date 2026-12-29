/** What Siri, Shortcuts (`native/app`), a notification's buttons, a push and iOS itself wake the app for, done with no screen open. */
import { AppState } from 'react-native'
import { itemText } from '@/model/chat/transcriptItem'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { answerTiming, answerWhenLoaded, notAnswerable, outcomeWords, parseResponse } from '@/model/notifications/answers'
import { lastReply } from '@/model/voice/pushToTalk'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { native, type Work } from '../modules/notification-answers'
import { native as log } from '../modules/phone-log'
import { sendAnswer } from './answers'
import { runningApp } from './brain'
import { callWhenFree } from './call/asked'
import { navigation, openChat } from './navigation'
import { settleOutside } from './outside'
import { checkIn, warmUp } from './outside/background'
import { until } from './outside/until'
import { phoneAccess } from './phone/access'
import { tailscale } from './phone/tailnet'

/** Kept back from what iOS gives, for saying how it went. */
const spareMs = 1_500
/** An app that just started is still reading its saved chats. */
const restoreMs = 3_000
const connectMs = 15_000
const refusalMs = 3_000

/** Words for Siri to say when it can't do it. */
class CantDo extends Error {}

export function hearWork() {
  if (!native?.takeWork) return
  native.addListener('onWork', () => void takeWork())
  void takeWork()
}

async function takeWork() {
  for (let work = await native!.takeWork(); work; work = await native!.takeWork()) void run(work)
}

async function run(work: Work) {
  const ms = stopwatch()
  const rest = tailscale.hold()
  let answer: Record<string, string> = {}
  let refusal: string | null = null
  try {
    answer = await doWork(work)
    watch('work.finished', { kind: work.kind, ms: ms(), since_asked_ms: Math.round(Date.now() - work.at) })
  } catch (error) {
    watch('problem.work', { kind: work.kind, ms: ms(), words: safeWords(error) })
    refusal = error instanceof CantDo ? error.message : 'Usual Bot couldn’t finish that. Try again.'
  }
  // First, so the time it takes to close begins before iOS takes this work's back.
  rest()
  await native!.finishWork(work.id, answer, refusal)
}

export async function doWork(work: Work): Promise<Record<string, string>> {
  if (work.kind === 'phone') {
    await phoneAccess.answerWoken(work.until - spareMs)
    return {}
  }
  const { gateway = '', chat = '', name = '', text = '' } = work.fields
  const deadline = work.until - spareMs
  switch (work.kind) {
    case 'checkIn':
    case 'woken': {
      const app = await runningApp()
      await (work.kind === 'checkIn' ? checkIn(app, deadline) : warmUp(app, gateway, chat, deadline))
      await settleOutside()
      return {}
    }
    case 'respond':
      await respond(work)
      return {}
    case 'call':
      await startCall(gateway, chat, name)
      return {}
    case 'routines':
      return { routines: JSON.stringify(await routines(deadline)) }
    case 'runRoutine':
      return { name: await runRoutine(work.fields, deadline) }
    case 'mark':
      return { marked: String(markSlowMoment()) }
  }
  const outcome = await sendAnswer({ id: work.id, gateway, chat, name, text, at: work.at }, {})
  if (outcome.kind === 'failed') throw new CantDo(outcome.reason)
  if (outcome.kind === 'kept') throw new CantDo('Usual Bot couldn’t reach your gateway in time. Your message goes when you next open the app.')
  if (work.kind === 'message') return { said: outcome.isQueued ? 'queued' : 'sent' }
  return { answer: (await reply(chat, text.trim(), deadline)) ?? `${name} is still working on it. The answer will be in the chat.` }
}

/** You say this felt slow: a line with what was on screen. `false` while nothing records. */
function markSlowMoment(): boolean {
  if (!log?.records?.()) return false
  watch('moment.marked', { screen: navigation.isReady() ? (navigation.getCurrentRoute()?.name ?? null) : null, app: AppState.currentState })
  return true
}

/** The gateway it was chosen on, once it's the one in use. */
async function gatewayOf(id: string) {
  const app = await runningApp()
  const refusal = notAnswerable(app, id)
  if (refusal) throw new CantDo(refusal)
  return app.active!
}

async function startCall(gatewayId: string, chat: string, name: string) {
  const gateway = await gatewayOf(gatewayId)
  await until(() => gateway.contacts.length > 0, Date.now() + restoreMs)
  const bot = gateway.contact(chat)
  if (bot?.kind !== 'agent') throw new CantDo('That Bot isn’t on this gateway any more. Choose another one.')
  openChat(chat, bot.name || name)
  void callWhenFree(gateway, chat)
}

/** One of a Bot's, for Siri to offer. */
interface OfferedRoutine {
  gateway: string
  bot: string
  botName: string
  id: string
  name: string
}

async function routines(deadline: number): Promise<OfferedRoutine[]> {
  const gateway = (await runningApp()).active
  if (!gateway) throw new CantDo('Usual Bot isn’t signed in. Open it and sign in, then try again.')
  await until(() => gateway.onlineLink !== null && gateway.contacts.length > 0, Math.min(deadline, Date.now() + connectMs))
  const bots = gateway.orderedContacts.filter(({ kind }) => kind === 'agent')
  const lists = bots.map((bot) => ({ bot, list: profileFeatures(gateway).routines(bot) }))
  // One that doesn't answer in time offers what it had.
  const read = Promise.all(lists.map(({ list }) => list.refresh()))
  await Promise.race([read, new Promise((resolve) => setTimeout(resolve, Math.max(0, deadline - Date.now())))])
  return lists.flatMap(({ bot, list }) => list.routines.map(({ id, name }) => ({ gateway: gateway.id, bot: bot.id, botName: bot.name, id, name })))
}

/** Starts it, as Run Now does: the gateway answers only when the run ends, so this waits just long enough for a refusal. */
async function runRoutine({ gateway: gatewayId = '', bot: botId = '', routine: id = '' }: Record<string, string>, deadline: number): Promise<string> {
  const gateway = await gatewayOf(gatewayId)
  if (!(await until(() => gateway.onlineLink !== null, Math.min(deadline, Date.now() + connectMs)))) throw new CantDo('Usual Bot couldn’t reach your gateway, so nothing was started.')
  const bot = gateway.contact(botId)
  if (!bot) throw new CantDo('That Bot isn’t on this gateway any more. Choose another one.')
  const list = profileFeatures(gateway).routines(bot)
  if (!list.routine(id)) await list.refresh()
  const routine = list.routine(id)
  if (!routine) throw new CantDo('That routine isn’t on this gateway any more. Choose another one.')
  list.runNow(routine)
  await until(() => !list.running.has(id), Math.min(deadline, Date.now() + refusalMs))
  const outcome = list.outcomes.get(id)
  if (outcome && !outcome.succeeded) throw new CantDo(outcome.message)
  return routine.name
}

/** Allow Once, Don't Allow, a question's choice or your own words, given on a notification. */
async function respond({ fields, until: limit }: Work) {
  const { gateway: gatewayId = '', chat = '', name = '', prompt = '', picked = '', shown, text } = fields
  const gateway = await gatewayOf(gatewayId)
  const response = parseResponse(
    picked.startsWith('choice.')
      ? { kind: 'pick', prompt, index: Number(picked.slice('choice.'.length)), shown }
      : picked === 'answer'
        ? { kind: 'answer', prompt, text }
        : { kind: 'approve', prompt, choice: picked === 'allow' ? 'once' : picked }
  )
  if (!response) throw new CantDo('Open the chat to answer it.')
  const outcome = await gateway.answerFirst(chat, () => answerWhenLoaded(gateway, chat, response, { ...answerTiming, limitMs: limit - Date.now() - spareMs }))
  watch('notification.answered', { kind: response.kind, how: outcome.kind })
  const words = outcomeWords(outcome, name)
  if (words) throw new CantDo(words.body)
}

/** The Bot's words after yours, once it's done. */
async function reply(chat: string, asked: string, deadline: number): Promise<string | null> {
  const thread = (await runningApp()).active!.thread(chat)
  while (Date.now() < deadline) {
    const yours = thread.state.items.findLastIndex(({ content }) => content.kind === 'user' && itemText(content)?.trim() === asked)
    const said = yours < 0 || thread.state.isRunning ? null : lastReply(thread.state.items, yours + 1)
    if (said) return said.text
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return null
}
