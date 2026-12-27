/**
 * Port of HermesKit/Chat/ChatThread+Queue.swift's queue held on Stop (Hermes 1.0) and
 * ChatThread.swift's `stopFailure`. A mixin of `ChatThread`.
 *
 * A gateway that can hold its own queue says so by putting `queue_held` in its lists of what waits
 * (`adoptQueueHold`); only then does Stop ask it to (`hold_queue`), so an older Hermes keeps the old
 * way: the queued messages come back and wait in this browser (`holdQueue`). Held on the gateway,
 * they go once you resume them, or behind them once you send another message. Helpers and
 * background commands carry on either way: Stop ends only the reply.
 */
import { describeError } from '@/gateway/errors'
import { field, uuid } from '@/gateway/json'
import type { ChatThread } from '@/model/chat/ChatThread'
import { isSendingQueued, type QueuedMessage, queuedMessage } from '@/model/chat/queuedMessage'

export class ThreadHeldQueue {
  /** Your Stop holds what waits on the gateway (Hermes 1.0). Resume sends it, and so does your next message, which goes after it. */
  get queueHeldByStop(): boolean {
    const thread = this as unknown as ChatThread
    return thread.gatewayHoldsQueue && thread.queue.some((item) => !item.isHeld && item.outbox === undefined)
  }

  /** Whether `item` is one the gateway holds for your Stop. */
  isHeldByStop(this: ChatThread, item: QueuedMessage): boolean {
    return !item.isHeld && item.outbox === undefined && this.queueHeldByStop
  }

  /** Reads whether the gateway holds its queue, from a list of what waits. Only a gateway that can hold it says. */
  adoptQueueHold(this: ChatThread, info: unknown) {
    const held = field(info, 'queue_held')
    if (typeof held !== 'boolean') return
    this.ownerHoldsQueue = true
    this.gatewayHoldsQueue = held
  }

  /** A message you send while the gateway holds the queue: it lets the held ones go, and they go first, so it waits behind them in the queue instead of showing as sent. */
  sendBehindHeld(this: ChatThread, text: string) {
    this.noteSent()
    this.gatewayHoldsQueue = false
    this.enqueueItem(queuedMessage(uuid(), text))
    if (this.isDemo) this.startNextDemoQueued()
  }

  /** Lets go of what the gateway holds for your Stop. Shown as sent at once; on a refusal the gateway's lists still say it's held. */
  releaseGatewayHold(this: ChatThread) {
    this.gatewayHoldsQueue = false
    if (this.isDemo) return this.startNextDemoQueued()
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    this.update()
    link.request('prompt.resume_queue', { session_id: sessionId }).catch((error: unknown) => {
      this.gatewayHoldsQueue = true
      this.notice(`Couldn’t send the queued messages: ${describeError(error)}`)
    })
  }

  /** Before a Stop the gateway holds: a widget's prompt isn't kept, since sent after you resume it would answer a click from long before. */
  async dropQueuedWidgetPrompts(this: ChatThread) {
    for (const item of [...this.queue]) {
      if (item.isFromWidget && !isSendingQueued(item)) await this.takeBack(item, true)
    }
  }
}
