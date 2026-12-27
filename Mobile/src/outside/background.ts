/**
 * The app off screen (`App/BackgroundCheckIn.swift`). iOS lets it go on for half a minute after you
 * leave: the link stays a while, so a quick look elsewhere doesn't cost a new connection, or until the
 * reply under way ends. After that it runs only when iOS wakes it: now and then by itself, or for a push.
 */
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { stopwatch, watch } from '@/model/watch/watch'
import { calls } from '../call/current'
import { page } from '../phone/page'
import { staying } from '../watch/recorder'
import { until } from './until'

/** With nothing running. */
const returnMs = 20_000
const replyMs = 25_000

const isWorking = (gateway: GatewayModel) => gateway.contacts.some(({ activity }) => activity === 'working')

export function followLeaving(app: AppModel): () => void {
  let isHolding = false
  return page.onVisibility(async () => {
    const gateway = app.active
    if (page.isVisible || !gateway) return
    // Now, not once a reply lets the app go: iOS may stop it any time.
    gateway.saveNow()
    if (isHolding) return
    isHolding = true
    const start = Date.now()
    await staying('left', async () => {
      if (!isWorking(gateway)) await until(() => page.isVisible || isWorking(gateway), start + returnMs)
      // A reply, or one that began meanwhile, a routine's say.
      if (!page.isVisible) await until(() => page.isVisible || !isWorking(gateway), start + replyMs)
      if (!page.isVisible) gateway.saveNow()
    })
    isHolding = false
  })
}

/** Every Bot with a chat has it open, or can't. */
const attachedAll = (gateway: GatewayModel) =>
  gateway.contacts.every(({ id, kind, chatId }) => {
    const thread = gateway.existingThread(id)
    return kind !== 'agent' || chatId === undefined || thread?.isAttached === true || thread?.phase === 'failed'
  })

/** iOS woke the app to look around: reads everything, and what a Bot did meanwhile notifies as it comes. */
export async function checkIn(app: AppModel, deadline: number) {
  const gateway = app.active
  // A Hermes Cloud machine that's asleep would wake for it: it says itself when there's something.
  if (!gateway || page.isVisible || calls.current || gateway.summary.cloudHome !== undefined) return
  const ms = stopwatch()
  const reads = gateway.rosterReads
  if (gateway.link?.status !== 'connecting') gateway.link?.check?.()
  const isDone = await until(() => {
    // Two reads, as rooms catch up after the first: the second needn't wait its turn.
    if (gateway.rosterReads < reads + 2) gateway.rosterClock.soon()
    return page.isVisible || (gateway.rosterReads >= reads + 2 && attachedAll(gateway))
  }, deadline)
  watch('check_in', { ms: ms(), done: isDone, online: gateway.onlineLink !== null })
  if (!page.isVisible) gateway.saveNow()
}

/** A push says a chat has something new: it's loaded before you tap. Only on the gateway in use; another waits for the tap. */
export async function warmUp(app: AppModel, gatewayId: string, chat: string, deadline: number) {
  const gateway = app.active
  if (!gateway || page.isVisible || (gatewayId && gateway.id !== gatewayId)) return
  const ms = stopwatch()
  const reads = gateway.rosterReads
  if (gateway.link?.status !== 'connecting') gateway.link?.check?.()
  const isLoaded = await until(() => {
    if (page.isVisible) return true
    const contact = gateway.contact(chat)
    if (gateway.onlineLink && contact?.kind === 'agent' && !gateway.thread(contact).isAttached && !gateway.thread(contact).isOpening) gateway.openThread(contact)
    return gateway.rosterReads > reads && (contact?.kind !== 'agent' || gateway.thread(contact).isAttached)
  }, deadline)
  watch('push.warmed', { ms: ms(), loaded: isLoaded })
  if (!page.isVisible) gateway.saveNow()
}
