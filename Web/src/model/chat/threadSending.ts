/**
 * Port of HermesKit/Chat/ChatThread.swift's actions: sending, attachments, steering, stopping and
 * reactions. A mixin of `ChatThread`.
 */
import { InvalidResponse } from '@/gateway/channel'
import { describeError } from '@/gateway/errors'
import { field, int, str, uuid } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import {
  type Attachment,
  attachmentKind,
  type AttachmentRef,
  AttachmentTooLarge,
  isTooLarge,
  parseRefLine,
  sizeLimit
} from '@/model/chat/attachment'
import type { ChatThread } from '@/model/chat/ChatThread'
import { goalCommands } from '@/model/chat/goal'
import { backgroundTaskIn, messageWithFiles, shownWithFiles, sideQuestionIn } from '@/model/chat/queuedMessage'
import { commandIn, leftOutNotice } from '@/model/chat/slashCommand'
import { reactionList, togglingReaction, type TranscriptItem } from '@/model/chat/transcriptItem'
import { used } from '@/model/watch/used'

/** A blob's bytes as base64, a piece at a time so a large file doesn't overflow the call stack. */
export async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000))
  return btoa(binary)
}

/**
 * Sends one file to the gateway: an image into the next turn's queue (`image.attach_bytes`), anything
 * else into the chat's workspace (`file.attach`). Larger files get longer, at roughly 100 KB/s at worst.
 */
export async function upload(attachment: Attachment, sessionId: string, link: Link): Promise<AttachmentRef> {
  if (isTooLarge(attachment)) throw new AttachmentTooLarge(sizeLimit(attachment))
  const timeout = (30 + Math.floor(attachment.data.size / 100_000)) * 1000
  const base64 = await blobBase64(attachment.data)
  if (attachmentKind(attachment) === 'image') {
    const result = await link.request('image.attach_bytes', { session_id: sessionId, content_base64: base64, filename: attachment.name }, timeout)
    const path = str(field(result, 'path'))
    if (field(result, 'attached') !== true || path === undefined) throw new InvalidResponse()
    return { kind: 'image', path }
  }
  const result = await link.request(
    'file.attach',
    { session_id: sessionId, name: attachment.name, data_url: 'data:application/octet-stream;base64,' + base64 },
    timeout
  )
  const line = str(field(result, 'ref_text'))
  const ref = line === undefined ? null : parseRefLine(line)
  if (!ref) throw new InvalidResponse()
  return ref
}

function roleOf(item: TranscriptItem): 'user' | 'assistant' | null {
  return item.content.kind === 'user' || item.content.kind === 'assistant' ? item.content.kind : null
}

export class ThreadSending {
  /** Attachments go out only between turns, one message at a time, and after what waits in the outbox. */
  get canSendAttachments(): boolean {
    const thread = this as unknown as ChatThread
    return thread.canSend && !thread.state.isRunning && !thread.isUploading && thread.outbox.length === 0
  }

  /** The message box can take files now: between turns, or into the queue behind a reply. */
  get takesAttachments(): boolean {
    const thread = this as unknown as ChatThread
    return thread.canSendAttachments || (thread.canQueue && !thread.isUploading && thread.outbox.length === 0)
  }

  /**
   * Sends a message. While the Bot works, the message steers the running turn instead. `/btw`,
   * `/bg`, `/reasoning` and the `/` menu's commands run; a message typed while one question waits
   * answers it. `spoken` marks a call's turn `voice_turn`, as Hermes's own app does: from Hermes
   * 1.0.3 the model's copy asks for a short reply that reads well aloud, and the chat keeps your
   * words. Only a plain new turn carries it.
   */
  send(this: ChatThread, raw: string, spoken = false) {
    this.dropOpening()
    // Another message in between: a later `/restart` counts what's running again.
    this.restartArmedAt = null
    const text = raw.trim()
    if (this.canSend) {
      const notice = leftOutNotice(text)
      if (notice !== null) return this.notice(notice)
    }
    if (this.holdForLater(text)) {
      // A command offline goes back in the box instead.
      if (!text.startsWith('/')) this.noteSent()
      return
    }
    // Your Stop holds the queue: this lets it go, and goes after it. Commands run as usual.
    if (this.canSend && this.queueHeldByStop && !this.state.isRunning && text !== '' && !text.startsWith('/') && !this.questionTheBoxAnswers) {
      return this.sendBehindHeld(text)
    }
    if (this.isDemo && this.canSend) {
      if (this.runDemoGoalCommand(text)) return this.noteSent()
      if (text === '') return
      this.noteSent()
      if (!this.state.isRunning) {
        this.state.sendLocally(text)
        this.update()
        return this.playDemoReply()
      }
      // Nor one to steer: the message shows, as it would.
      this.state.steerLocally(text)
      return this.update()
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (!this.canSend || text === '' || sessionId === null || !link) return
    // Commands, side questions and answers too: what you wrote went.
    this.noteSent(spoken)
    const question = sideQuestionIn(text)
    if (question !== null) return this.askOnTheSide(question)
    const task = backgroundTaskIn(text)
    if (task !== null) return this.runInBackground(task)
    if (text.split(' ')[0].toLowerCase() === '/reasoning') return this.runReasoningCommand(text)
    const command = commandIn(text, this.commands)
    if (command && (!this.state.isRunning || goalCommands.has(command.name.toLowerCase()))) {
      void this.run(command, text, sessionId, link)
      return
    }
    const prompt = this.questionTheBoxAnswers
    if (prompt) return this.answerQuestion(prompt, { [prompt.questions[0].id]: [text] })
    if (this.state.isRunning) return this.steer(text, sessionId, link)
    this.state.sendLocally(text)
    this.update()
    void this.submit(text, sessionId, link, spoken ? { voice_turn: true } : {})
  }

  /**
   * Something the voice handed to Hermes: sent as your message with the recent spoken exchange
   * (`voice_context`, for the model only) on the `voice-live` surface, so Hermes answers for speaking. A
   * reply still running is stopped first: the newest request wins.
   */
  async delegate(this: ChatThread, prompt: string, spokenContext: string) {
    const words = prompt.trim()
    if (words === '' || !this.canSend) return
    if (this.state.isRunning) {
      this.stop()
      for (let tries = 0; tries < 50 && this.state.isRunning; tries++) await new Promise((resolve) => setTimeout(resolve, 100))
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    this.state.sendLocally(words)
    this.update()
    await this.submit(words, sessionId, link, { surface: 'voice-live', voice_context: spokenContext.slice(-6_000) })
  }

  /**
   * Uploads `attachments` to the chat, then sends them with `text`. Resolves to whether the message
   * went out. On a failed upload nothing is sent, a notice says which file and why, and the caller
   * keeps the draft. While a reply runs, the message and its files wait in the queue: a running turn
   * takes only text.
   */
  async sendWithAttachments(this: ChatThread, raw: string, attachments: Attachment[]): Promise<boolean> {
    this.dropOpening()
    this.restartArmedAt = null
    const text = raw.trim()
    if (attachments.length === 0) {
      if (!(this.canSend || this.canHold) || text === '') return false
      this.send(text)
      return true
    }
    used('files')
    const queueing = this.state.isRunning
    if (!(queueing ? this.takesAttachments : this.canSendAttachments)) return false
    if (this.isDemo) {
      this.noteSent()
      // No gateway to upload to: the files show by name, and queued ones wait as on one.
      if (!queueing) {
        this.sendDemo(text, attachments)
        return true
      }
      this.enqueueFiles(text, this.demoRefs(attachments), attachments)
      return true
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return false
    this.isUploading = true
    this.update()
    try {
      const sent: AttachmentRef[] = []
      for (const attachment of attachments) {
        try {
          sent.push(await upload(attachment, sessionId, link))
        } catch (error) {
          // Images already queued would ride along with the next message: take them back.
          for (const ref of sent) {
            if (ref.kind === 'image') await link.request('image.detach', { session_id: sessionId, path: ref.path }).catch(() => undefined)
          }
          this.state.addNotice(`Couldn’t attach ${attachment.name}: ${describeError(error)}`)
          return false
        }
      }
      sent.forEach((ref, index) => ref.kind === 'image' && this.sentImages.set(ref.path, attachments[index].data))
      this.noteSent()
      // Still running once the files are up: they wait with the message. Ended meanwhile: they
      // go now, as between turns, unless your Stop holds the queue: then they go after it.
      if (queueing && this.canQueue) {
        this.enqueueFiles(text, sent, attachments)
        return true
      }
      if (this.queueHeldByStop) {
        this.gatewayHoldsQueue = false
        this.enqueueFiles(text, sent, attachments)
        return true
      }
      this.state.sendLocally(shownWithFiles(text, sent))
      this.update()
      await this.submit(messageWithFiles(text, sent), sessionId, link)
      return true
    } finally {
      this.isUploading = false
      this.update()
    }
  }

  /** Starts a turn. The gateway lists every message as queued for a moment before it starts, so a message sent as a turn is noted (`sentDirectly`). */
  async submit(this: ChatThread, text: string, sessionId: string, link: Link, extra: Record<string, unknown> = {}) {
    try {
      const params: Record<string, unknown> = { session_id: sessionId, text, ...extra }
      const id = str(params.submission_id) ?? uuid()
      this.sentDirectly.add(id)
      params.submission_id = id
      await link.request('prompt.submit', params)
    } catch (error) {
      this.state.addNotice(describeError(error))
      this.state.endTurnLocally()
      this.update()
    }
  }

  steer(this: ChatThread, text: string, sessionId: string, link: Link) {
    this.state.steerLocally(text)
    this.update()
    void (async () => {
      try {
        const result = await link.request('session.steer', { session_id: sessionId, text })
        const status = str(field(result, 'status'))
        if (status === 'rejected') {
          // The turn ended before the message arrived: send it as the next turn.
          this.state.beginTurn()
          this.update()
          await this.submit(text, sessionId, link)
        } else if (status === 'unconfirmed') {
          // Sending it again could ask the Bot twice.
          this.notice('The Bot may have missed your message. If its reply ignores it, send it again.')
        }
      } catch (error) {
        this.notice(describeError(error))
      }
    })()
  }

  /**
   * Asks the Bot to stop the running turn. The gateway confirms with an "interrupted" reply. Queued
   * messages are held, so stopping doesn't start the next one: by the gateway where it can
   * (`threadHeldQueue.ts`), otherwise taken back and held here. Helpers in the background and
   * commands the Bot left running carry on. A goal isn't stopped by this: Hermes judges what the
   * reply got to and sends the Bot on (`stopGoal()`).
   */
  stop(this: ChatThread) {
    if (this.isDemo && this.state.isRunning) {
      // The demo's running reply has no gateway to interrupt it.
      this.cancelDemoTimers()
      this.queue = this.queue.filter((item) => !item.isFromWidget)
      if (this.ownerHoldsQueue) this.gatewayHoldsQueue = this.queuedOnGateway.length > 0
      else this.queue = this.queue.map((item) => (item.outbox === undefined ? { ...item, isHeld: true } : item))
      this.apply(this.demoEvent('message.complete', { status: 'interrupted' }))
      return
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (!this.state.isRunning || sessionId === null || !link) return
    this.stopFailure = null
    this.update()
    void (async () => {
      const params: Record<string, unknown> = { session_id: sessionId }
      if (this.ownerHoldsQueue) {
        // The gateway keeps what's queued there, held, in the same step it stops the reply.
        await this.dropQueuedWidgetPrompts()
        params.hold_queue = true
      } else {
        await this.holdQueue()
      }
      try {
        await link.request('session.interrupt', params)
        if (this.goal?.status === 'active') this.notice('The goal carries on after this reply. Stop Goal ends it.')
      } catch (error) {
        // Still running: the bar over the message box says so, with Retry.
        if (this.state.isRunning) {
          this.stopFailure = describeError(error)
          this.update()
        }
      }
    })()
  }

  /** Whether `item` can take a reaction: a message in the store, or the newest of its kind, which the gateway finds without a row. */
  canReact(this: ChatThread, item: TranscriptItem): boolean {
    const role = roleOf(item)
    if (!this.canSend || role === null) return false
    if (item.rowId !== null) return true
    const newest = [...this.state.items].reverse().find((other) => roleOf(other) === role)
    return newest?.id === item.id
  }

  /** Reacts to a message with `emoji`, or clears your reaction with `null`. The same emoji again takes it back. Shows at once; a refusal puts the old reactions back with a notice. */
  react(this: ChatThread, emoji: string | null, item: TranscriptItem) {
    const role = roleOf(item)
    const sessionId = this.sessionId
    const link = this.context.link()
    if (!this.canReact(item) || role === null || sessionId === null || !link) return
    const before = item.reactions
    this.state.setReactions(togglingReaction(emoji, before), item.id)
    this.update()
    const params: Record<string, unknown> = { session_id: sessionId, emoji, author: 'user' }
    if (item.rowId !== null) params.row_id = item.rowId
    else params.newest_role = role
    void link.request('message.react', params).then(
      (result) => {
        this.state.setReactions(reactionList(field(result, 'reactions')), item.id, int(field(result, 'row_id')) ?? null)
        this.update()
      },
      (error) => {
        this.state.setReactions(before, item.id)
        this.notice(`Couldn’t react: ${describeError(error)}`)
      }
    )
  }
}
