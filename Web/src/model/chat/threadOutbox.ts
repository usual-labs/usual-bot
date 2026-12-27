/**
 * Port of HermesKit/Chat/ChatThread+Outbox.swift. A mixin of `ChatThread`.
 *
 * The outbox: messages written while the gateway can't be reached or the chat is reconnecting.
 * They wait in `queue`, after what waits on the gateway, show at the end of the chat, and go in
 * order once the chat is back, as messages of their own: they join the gateway's queue (`admit`)
 * under the ID they were written with, so a try that went unheard can't send one twice. A message
 * written while some still wait goes behind them. This browser keeps them beside the drafts
 * (`Drafts.outbox`), so they survive a reload, and forgets them when the gateway signs out. Commands
 * and files don't wait: a command does its work when you send it, and files go up to the gateway
 * before the message, so both stay in the box.
 */
import { ApiFailure } from '@/api'
import { CanonicalRefusal, describeRefusal, GatewayRPCError } from '@/gateway/channel'
import { describeError, errorWords, isTimeout } from '@/gateway/errors'
import { uuid } from '@/gateway/json'
import type { ChatThread } from '@/model/chat/ChatThread'
import { isOutbox, type QueuedMessage, queuedMessage } from '@/model/chat/queuedMessage'

/** What a message waiting to send says under it. */
export type OutboxStatus =
  /** The chat isn't connected: it goes once it is. */
  | { kind: 'waitingForGateway' }
  /** One written before it wasn't sent, and messages go in order. */
  | { kind: 'waitingBehind' }
  /** You stopped the reply before it: it goes with your next message, or Send. */
  | { kind: 'heldByStop' }
  | { kind: 'sending' }
  /** With why, in the gateway's words. */
  | { kind: 'notSent'; reason: string }

/** A try that didn't go is tried again this long after, when the link is still up. */
export const outboxRetryMs = 5000

/** The link went: the chat attaching again sends what waits. */
function linkWent(error: unknown): boolean {
  if (error instanceof ApiFailure) return error.code === 'unreachable'
  if (!(error instanceof Error)) return false
  const words: string[] = [errorWords.disconnected, errorWords.notConnected, errorWords.serverUnreachable, errorWords.noNetwork]
  return words.includes(error.message)
}

/**
 * Errors that say nothing about the message: the link went, the answer didn't come, or Hermes is
 * restarting. The same message can go again safely: the gateway answers a second try of an ID it
 * took with the first one's receipt.
 */
export function isTemporary(error: unknown): boolean {
  if (linkWent(error) || isTimeout(error)) return true
  if (error instanceof CanonicalRefusal) return error.reason === 'runtime_draining'
  if (error instanceof GatewayRPCError) return error.reason === 'runtime_draining' || error.message === 'runtime_draining' || error.message === describeRefusal('runtime_draining')
  return false
}

export class ThreadOutbox {
  /** Nothing can go now, but nothing's wrong with the chat: it's opening or reconnecting, and a message can wait for it. */
  get canHold(): boolean {
    const thread = this as unknown as ChatThread
    return !thread.canSend && thread.isCatchingUp
  }

  /** The messages waiting to send, in the order they'll go. */
  get outbox(): QueuedMessage[] {
    return (this as unknown as ChatThread).queue.filter(isOutbox)
  }

  /** What waits on the gateway, or is held here by Stop: the queue above the message box. */
  get queuedOnGateway(): QueuedMessage[] {
    return (this as unknown as ChatThread).queue.filter((item) => !isOutbox(item))
  }

  outboxStatus(this: ChatThread, item: QueuedMessage): OutboxStatus | null {
    switch (item.outbox) {
      case undefined:
        return null
      case 'failed':
        return { kind: 'notSent', reason: item.failure ?? 'Your gateway didn’t take it.' }
      case 'sending':
        return { kind: 'sending' }
      case 'waiting': {
        if (!this.canSend) return { kind: 'waitingForGateway' }
        const before = this.queue.slice(
          0,
          this.queue.findIndex((queued) => queued.id === item.id)
        )
        if (before.some((queued) => queued.outbox === 'failed')) return { kind: 'waitingBehind' }
        if (this.outboxPaused) return { kind: 'heldByStop' }
        return { kind: 'sending' }
      }
    }
  }

  // MARK: - Your actions

  /** Keeps `text` to send later when it can't go now, or when messages written earlier still wait: `true` when it's taken care of, kept or refused with a notice. */
  holdForLater(this: ChatThread, text: string): boolean {
    if (text === '') return false
    const behind = this.outbox.length > 0
    if (!(this.canHold || (this.canSend && behind && !this.questionTheBoxAnswers))) return false
    if (text.startsWith('/')) {
      // Commands run when you send them, so they don't wait in line.
      if (this.canSend) return false
      this.prefill = text
      this.notice('Commands need the gateway, so this one is back in the box. Send it once you’re connected.')
      return true
    }
    this.sendWhenAble(text)
    this.comeBackInDemo()
    return true
  }

  /**
   * Keeps `text` here first, then sends it once the chat can, behind what already waits: the ID it
   * goes under. For an answer typed on a notification, too: the phone may stop the app at any moment.
   */
  sendWhenAble(this: ChatThread, text: string): string {
    const message = queuedMessage(uuid(), text, { outbox: 'waiting' })
    this.queue = [...this.queue, message]
    // Something new from you: what Stop held back goes again, before it.
    this.outboxPaused = false
    this.update()
    this.flushOutbox()
    return message.id
  }

  /** Tries a message that wasn't sent again, in its place: the ones behind it wait for it. For one Stop held back, sends what waits. */
  retryUnsent(this: ChatThread, item: QueuedMessage) {
    const current = this.queue.find((queued) => queued.id === item.id)
    if (!current || !this.canRetryUnsent(current)) return
    this.queue = this.queue.map((queued) => (queued.id === item.id ? { ...queued, outbox: 'waiting', failure: undefined } : queued))
    this.outboxPaused = false
    this.update()
    this.flushOutbox()
  }

  /** Not sent, or held back by Stop. */
  canRetryUnsent(this: ChatThread, item: QueuedMessage): boolean {
    return item.outbox === 'failed' || (item.outbox === 'waiting' && this.outboxPaused && this.canSend)
  }

  /** A reply ended. One you stopped holds what waits back, as Stop holds the queue, until you send something or choose Send. */
  outboxAfterReply(this: ChatThread, payload: unknown) {
    if (typeof payload === 'object' && payload !== null && (payload as Record<string, unknown>).status === 'interrupted' && this.outbox.length > 0) {
      this.outboxPaused = true
      return
    }
    this.flushOutbox()
  }

  /** Takes a waiting or unsent message out and puts its words in the message box. */
  editUnsent(this: ChatThread, item: QueuedMessage) {
    const current = this.queue.find((queued) => queued.id === item.id)
    if (!current || !canChangeUnsent(current)) return
    this.queue = this.queue.filter((queued) => queued.id !== item.id)
    this.prefill = current.text
    this.update()
    this.flushOutbox()
  }

  /** Deletes a waiting or unsent message; the ones behind it can go. */
  deleteUnsent(this: ChatThread, item: QueuedMessage) {
    const current = this.queue.find((queued) => queued.id === item.id)
    if (!current || !canChangeUnsent(current)) return
    this.queue = this.queue.filter((queued) => queued.id !== item.id)
    this.update()
    this.flushOutbox()
  }

  // MARK: - Sending

  /**
   * Sends what waits, in order, once the chat can. Called on attaching, when a reply ends and when a
   * message joins the outbox. Stops at a message that wasn't sent: the ones behind it wait for you to
   * retry or delete it.
   */
  flushOutbox(this: ChatThread) {
    if (!this.canSend || this.isSendingOutbox || this.outboxPaused) return
    const first = this.queue.find(isOutbox)
    if (!first || first.outbox !== 'waiting') return
    if (this.isDemo) return this.sendDemoOutbox()
    this.isSendingOutbox = true
    void this.admitOutbox().finally(() => (this.isSendingOutbox = false))
  }

  /** Each joins the gateway's queue, or starts when nothing runs (`admit`). */
  async admitOutbox(this: ChatThread) {
    while (this.canSend) {
      const first = this.queue.find(isOutbox)
      if (!first || first.outbox !== 'waiting') return
      const sending: QueuedMessage = { ...first, outbox: 'sending' }
      this.queue = this.queue.map((queued) => (queued.id === first.id ? sending : queued))
      this.update()
      if ((await this.admit(sending)) !== null) return
    }
  }

  /**
   * A try that didn't go: back to waiting when the link went or Hermes is restarting, "Not sent" with
   * why otherwise. Sent under the same ID again, a message the gateway did take can't go twice.
   */
  notSent(this: ChatThread, id: string, error: unknown) {
    const temporary = isTemporary(error)
    this.queue = this.queue.map((queued) =>
      queued.id !== id ? queued : { ...queued, admissionId: undefined, outbox: temporary ? 'waiting' : 'failed', failure: temporary ? undefined : describeError(error) }
    )
    this.update()
    // The link may still be up, so nothing else would start it again.
    if (temporary && !linkWent(error)) setTimeout(() => this.flushOutbox(), outboxRetryMs)
  }

  /** Takes in what this browser kept from before the page was closed. One that was on its way waits again: sent under the same ID, the gateway can't take it twice. */
  restoreOutbox(this: ChatThread, saved: readonly QueuedMessage[]) {
    const known = new Set(this.queue.map((item) => item.id))
    const added = saved.filter((item) => isOutbox(item) && !known.has(item.id)).map((item): QueuedMessage => (item.outbox === 'sending' ? { ...item, outbox: 'waiting' } : item))
    if (added.length === 0) return
    this.queue = [...this.queue, ...added]
    this.update()
    this.flushOutbox()
  }

  // MARK: - The demo

  /** The demo: no gateway to queue on, so one at a time, each with its scripted reply. */
  sendDemoOutbox(this: ChatThread) {
    if (this.state.isRunning) return
    const item = this.queue.find(isOutbox)
    if (!item || item.outbox !== 'waiting') return
    this.queue = this.queue.filter((queued) => queued.id !== item.id)
    this.state.sendLocally(item.text)
    this.update()
    this.playDemoReply()
  }

  /** The demo: this chat is reconnecting, and comes back a few seconds after you first look at it or write to it, so what waits to send goes. */
  showDemoReconnecting(this: ChatThread) {
    this.sessionId = null
    this.detachedAt = Date.now()
    this.demoComesBack = true
    this.update()
  }

  comeBackInDemo(this: ChatThread) {
    if (!this.demoComesBack) return
    this.demoComesBack = false
    this.demoTimers.add(
      setTimeout(() => {
        if (this.sessionId !== null) return
        this.sessionId = 'sample'
        this.detachedAt = null
        this.update()
        this.flushOutbox()
      }, demoComeBackMs)
    )
  }
}

/** How long the demo's reconnecting chat takes to come back. */
export const demoComeBackMs = 8000

/** One on its way can't be taken back: the gateway may already have it. */
export function canChangeUnsent(item: QueuedMessage): boolean {
  return item.outbox === 'waiting' || item.outbox === 'failed'
}
