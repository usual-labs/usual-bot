/** What Siri, Shortcuts (`native/app`), a notification's buttons and a push that woke the app ask for, done with no screen open. */
import { itemText } from '@/model/chat/transcriptItem'
import { answerTiming, answerWhenLoaded, notAnswerable, outcomeWords, parseResponse } from '@/model/notifications/answers'
import { lastReply } from '@/model/voice/pushToTalk'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { native, type Work } from '../modules/notification-answers'
import { sendAnswer } from './answers'
import { runningApp } from './brain'
import { phoneAccess } from './phone/access'
import { trials } from './trials/trials'

/** Kept back from what iOS gives, for saying how it went. */
const spareMs = 1_500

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
  try {
    const answer = await doWork(work)
    watch('work.finished', { kind: work.kind, ms: ms(), since_asked_ms: Math.round(Date.now() - work.at) })
    await native!.finishWork(work.id, answer, null)
  } catch (error) {
    watch('problem.work', { kind: work.kind, ms: ms(), words: safeWords(error) })
    await native!.finishWork(work.id, {}, error instanceof CantDo ? error.message : 'Usual Bot couldn’t finish that. Try again.')
  }
}

export async function doWork(work: Work): Promise<Record<string, string>> {
  if (work.kind === 'mark') {
    trials.mark()
    return {}
  }
  if (work.kind === 'phone') {
    await phoneAccess.answerWoken(work.until - spareMs)
    return {}
  }
  const { gateway = '', chat = '', name = '', text = '' } = work.fields
  if (work.kind === 'respond') {
    await respond(work)
    return {}
  }
  const outcome = await sendAnswer({ id: work.id, gateway, chat, name, text, at: work.at, since: work.at }, {})
  if (outcome.kind === 'failed') throw new CantDo(outcome.reason)
  if (outcome.kind === 'kept') throw new CantDo('Usual Bot couldn’t reach your gateway in time. Your message goes when you next open the app.')
  if (work.kind === 'message') return {}
  return { answer: (await reply(chat, text.trim(), work.until - spareMs)) ?? `${name} is still working on it. The answer will be in the chat.` }
}

/** Allow Once, Deny or a question's choice, picked on a notification. */
async function respond({ fields, until }: Work) {
  const app = await runningApp()
  const { gateway = '', chat = '', name = '', prompt = '', picked = '', shown } = fields
  const refusal = notAnswerable(app, gateway)
  if (refusal) throw new CantDo(refusal)
  const response = parseResponse(picked.startsWith('choice.') ? { kind: 'pick', prompt, index: Number(picked.slice('choice.'.length)), shown } : { kind: 'approve', prompt, choice: picked === 'allow' ? 'once' : picked })
  if (!response) throw new CantDo('Open the chat to answer it.')
  const outcome = await app.active!.answerFirst(chat, () => answerWhenLoaded(app.active!, chat, response, { ...answerTiming, limitMs: until - Date.now() - spareMs }))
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
