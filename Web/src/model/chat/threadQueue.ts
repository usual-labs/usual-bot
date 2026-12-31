/**
 * A mixin of `ChatThread`.
 *
 * The queue is the gateway's own (Hermes keeps one per chat and the official app shows the same
 * one), so a queued message goes out even with this page closed. Everything you can do to a queued
 * message starts by taking it back with `prompt.cancel`; see `docs/agents/canonical-protocol.md`.
 */
import { describeError, errorWords } from '@/gateway/errors'
import { field, rows, str, uuid } from '@/gateway/json'
import { readPagePrompt } from '@/model/artifacts/pagePrompt'
import type { Attachment, AttachmentRef } from '@/model/chat/attachment'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type LostTurn, parseLostTurn } from '@/model/chat/lostTurn'
import {
  canEditQueued,
  isSendingQueued,
  queuedFiles,
  type QueuedMessage,
  queuedMessage,
  queuedShown,
  queuedSubmitParams
} from '@/model/chat/queuedMessage'

export class ThreadQueue {
  /** A message can wait for the running reply to end: the gateway's own listener keeps a queue that can be listed and taken back. */
  get canQueue(): boolean {
    const thread = this as unknown as ChatThread
    return thread.canSend && thread.state.isRunning
  }

  /** Whether any queued message is held in this app. */
  get holdsQueue(): boolean {
    return (this as unknown as ChatThread).queue.some((item) => item.isHeld)
  }

  // MARK: - Your actions

  /** Queues `text` behind the running reply. With nothing running, or for a command, it's sent as usual: commands run when you send them. */
  enqueue(this: ChatThread, raw: string) {
    const text = raw.trim()
    if (!this.canQueue || text === '' || text.startsWith('/')) return this.send(text)
    this.noteSent()
    this.enqueueItem(queuedMessage(uuid(), text))
  }

  /** Queues a message whose files are already on the gateway (`sendWithAttachments`). Its text isn't read for commands. */
  enqueueFiles(this: ChatThread, text: string, files: AttachmentRef[], originals: Attachment[]) {
    this.enqueueItem(queuedMessage(uuid(), text, { files, originals }))
  }

  enqueueItem(this: ChatThread, item: QueuedMessage) {
    const queued = this.isDemo ? { ...item, admissionId: 'demo' } : item
    this.queue = [...this.queue, queued]
    this.update()
    if (!this.isDemo) void this.admit(queued)
  }

  /** Whether Send Now can take `item` at the moment: files can't join a running reply, which takes only text. */
  canSendNow(this: ChatThread, item: QueuedMessage): boolean {
    return this.canSend && !item.isFromWidget && (queuedFiles(item).length === 0 || !this.state.isRunning) && !this.isHeldByStop(item)
  }

  /** Sends a queued message at once: into the running reply as a steer, or as the next message when nothing runs. */
  sendNow(this: ChatThread, item: QueuedMessage) {
    if (!this.canSendNow(item) || !this.queue.some((queued) => queued.id === item.id)) return
    void (async () => {
      if (!(await this.takeBack(item))) return
      if (queuedFiles(item).length === 0 || this.isDemo) return this.send(this.isDemo ? queuedShown(item) : item.text)
      const sessionId = this.sessionId
      const link = this.context.link()
      if (sessionId === null || !link) return
      this.noteSent()
      this.state.sendLocally(queuedShown(item))
      this.update()
      await this.submit(item.text, sessionId, link, queuedSubmitParams(item))
    })()
  }

  /** Takes a queued message out of the queue and puts its text and files in the message box (`prefill`, `returnedAttachments`). */
  editQueued(this: ChatThread, item: QueuedMessage) {
    if (!this.queue.some((queued) => queued.id === item.id) || !canEditQueued(item)) return
    void (async () => {
      if (!(await this.takeBack(item))) return
      if (item.text !== '') this.prefill = item.text
      this.returnedAttachments = [...this.returnedAttachments, ...(item.originals ?? [])]
      this.update()
    })()
  }

  removeQueued(this: ChatThread, item: QueuedMessage) {
    if (!this.queue.some((queued) => queued.id === item.id)) return
    void this.takeBack(item)
  }

  /** Sends the held messages, in order: the gateway's with `prompt.resume_queue`, and the ones held here queued again behind them. With nothing running the first starts at once. */
  resumeQueue(this: ChatThread) {
    if (!this.canSend) return
    if (this.queueHeldByStop) this.releaseGatewayHold()
    const held = this.queue.filter((item) => item.isHeld)
    this.queue = this.queue.map((item) => (item.isHeld ? { ...item, isHeld: false } : item))
    if (this.isDemo) {
      this.queue = this.queue.map((item) => (item.outbox === undefined ? { ...item, admissionId: 'demo' } : item))
      this.update()
      if (!this.state.isRunning) this.startNextDemoQueued()
      return
    }
    this.update()
    // One at a time, so the gateway queues them in this order.
    void (async () => {
      for (const item of held) await this.admit({ ...item, isHeld: false })
    })()
  }

  // MARK: - The gateway's queue

  /**
   * Gives a queued message to the gateway, which sends it when the turns before it end. A failure
   * holds it here under the same ID: the gateway answers a second try of an ID it did take with the
   * first one's receipt, so trying again can't send the message twice. A widget's prompt isn't held
   * but dropped, and the failure returned for the widget to hear.
   */
  async admit(this: ChatThread, item: QueuedMessage): Promise<unknown> {
    try {
      const sessionId = this.sessionId
      const link = this.context.link()
      if (sessionId === null || !link) throw new Error(errorWords.disconnected)
      const receipt = await link.request('prompt.submit', { ...queuedSubmitParams(item), session_id: sessionId, submission_id: item.id })
      if (!this.queue.some((queued) => queued.id === item.id)) return null
      const status = str(field(receipt, 'status'))
      if (status === 'started') this.began(item.id)
      // An earlier try that didn't hear back had gone out after all.
      else if (status === 'terminal') this.queue = this.queue.filter((queued) => queued.id !== item.id)
      else {
        const admission = str(field(receipt, 'admission_id'))
        // Written offline, it's in the gateway's queue now, behind the reply.
        this.queue = this.queue.map((queued) => (queued.id === item.id ? { ...queued, admissionId: admission, outbox: undefined, failure: undefined } : queued))
      }
      this.update()
      return null
    } catch (error) {
      const found = this.queue.some((queued) => queued.id === item.id)
      if (item.isFromWidget) {
        this.queue = this.queue.filter((queued) => queued.id !== item.id)
        this.update()
        return error
      }
      if (!found) return error
      if (item.outbox !== undefined) {
        this.notSent(item.id, error)
        return error
      }
      this.queue = this.queue.map((queued) => (queued.id === item.id ? { ...queued, isHeld: true, admissionId: undefined } : queued))
      this.notice(`The gateway couldn’t queue it, so it’s queued here: ${describeError(error)}`)
      return error
    }
  }

  /**
   * Takes a message out of the queue: off the gateway with `prompt.cancel`, or out of this app
   * when it's held. `false` when it's still there or had already started. The gateway stops a
   * started one in the same call, so the message then shows as sent, with a notice unless `quiet`.
   */
  async takeBack(this: ChatThread, item: QueuedMessage, quiet = false): Promise<boolean> {
    const index = this.queue.findIndex((queued) => queued.id === item.id)
    if (index < 0) return false
    const current = this.queue[index]
    if (current.isHeld || this.isDemo) {
      this.queue = this.queue.filter((queued) => queued.id !== item.id)
      this.update()
      return true
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (current.admissionId === undefined || sessionId === null || !link) return false
    // The gateway's lists leave it out from here on, so it doesn't come back while this runs.
    this.takenBack.add(item.id)
    this.queue = this.queue.filter((queued) => queued.id !== item.id)
    this.update()
    try {
      const receipt = await link.request('prompt.cancel', { session_id: sessionId, admission_id: current.admissionId })
      if (field(receipt, 'status') === 'terminal' && field(receipt, 'outcome') === 'cancelled') return true
      this.showStarted(current)
      if (!quiet) this.state.addNotice('That message had already started, so its reply was stopped.')
      this.update()
    } catch (error) {
      this.takenBack.delete(item.id)
      const queue = [...this.queue]
      queue.splice(Math.min(index, queue.length), 0, current)
      this.queue = queue
      this.notice(`Couldn’t take your queued message back: ${describeError(error)}`)
    }
    return false
  }

  /** Before Stop: the gateway would start the next queued message the moment the reply stops, so they come back first and are held here until you resume them. */
  async holdQueue(this: ChatThread) {
    for (const item of [...this.queue]) {
      if (item.isHeld || isSendingQueued(item)) continue
      if (this.isDemo) {
        this.queue = this.queue.map((queued) => (queued.id === item.id ? { ...queued, isHeld: true } : queued))
      } else if ((await this.takeBack(item, true)) && !item.isFromWidget) {
        // A new ID: the gateway knows the old one as cancelled. A widget's prompt isn't kept: sent
        // after you resume, it would answer a click from long before.
        this.queue = [...this.queue, queuedMessage(uuid(), item.text, { isHeld: true, files: item.files, originals: item.originals })]
      }
    }
    this.update()
  }

  /**
   * Reads the gateway's list of what's waiting and running (`pending`, in an attach's snapshot and
   * every `session.info` about the queue). `attaching`: the snapshot already shows the running turn's message.
   */
  adoptQueue(this: ChatThread, info: unknown, attaching = false) {
    const pending = field(info, 'pending')
    if (!Array.isArray(pending)) return
    this.adoptQueueHold(info)
    const runningField = field(info, 'running')
    const running = typeof runningField === 'boolean' ? runningField : this.state.isRunning
    const waiting: QueuedMessage[] = []
    const lost: LostTurn[] = []
    for (const row of pending) {
      // Lost in a restart, whoever sent it: it holds up everything behind it.
      if (field(row, 'status') === 'unknown') {
        const turn = parseLostTurn(row)
        if (turn) lost.push(turn)
        continue
      }
      // A message being steered into the reply is listed as started; it isn't a turn.
      const id = str(field(row, 'input_id'))
      const text = str(field(row, 'text'))
      if (id === undefined || text === undefined || this.sentDirectly.has(id) || this.takenBack.has(id) || field(row, 'steering') === true) continue
      const mine = this.queue.find((item) => item.id === id)
      const status = str(field(row, 'status'))
      if (status === 'queued') {
        // Another app's: only what the gateway offers queue controls for (typed messages, not a
        // routine's result), and only behind a reply. Anything sent to an idle chat is listed as
        // queued for a moment before it starts.
        if (!mine && !(running && rows(field(row, 'controls')).length > 0)) continue
        // Yours keeps what only this app knows: the text without file lines, the files.
        waiting.push({ ...(mine ?? queuedMessage(id, text)), isHeld: false, outbox: undefined, failure: undefined, admissionId: str(field(row, 'admission_id')) })
      } else if (status === 'started' && mine) {
        if (attaching) this.queue = this.queue.filter((item) => item.id !== id)
        else this.began(id)
      }
    }
    this.lostTurns = lost.filter((turn) => !this.discarding.has(turn.id))
    // Held ones first: they're older. One not listed any more has gone out or been taken back,
    // unless the gateway hasn't answered for it yet.
    const listed = new Set(waiting.map((item) => item.id))
    this.queue = [
      ...this.queue.filter((item) => item.isHeld && !listed.has(item.id)),
      ...waiting,
      ...this.queue.filter((item) => isSendingQueued(item) && !listed.has(item.id))
    ]
  }

  /** A queued message's turn began: it leaves the queue and shows as sent. */
  began(this: ChatThread, id: string) {
    const item = this.queue.find((queued) => queued.id === id)
    if (!item) return
    this.queue = this.queue.filter((queued) => queued.id !== id)
    this.showStarted(item)
  }

  showStarted(this: ChatThread, item: QueuedMessage) {
    const page = item.isFromWidget ? readPagePrompt(item.text) : null
    if (item.isFromWidget) {
      this.widgetTurnRunning = true
      if (!page) {
        // Nothing to show: the widget changing is the answer.
        if (!this.state.isRunning) this.state.beginTurn()
        return
      }
    }
    const text = queuedShown(item)
    if (this.elsewhereTurnStart !== null) {
      // `message.start` came first and marked where the turn begins.
      const start = this.elsewhereTurnStart
      this.elsewhereTurnStart = null
      this.state.insertPrompt({ role: 'user', text, reactions: [] }, start)
    } else if (page) {
      this.state.promptLocally({ kind: 'pagePrompt', ...page })
    } else if (this.state.isRunning) {
      this.state.steerLocally(text)
    } else {
      this.state.sendLocally(text)
    }
  }
}
