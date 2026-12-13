/**
 * Port of HermesKit/Routines/InboxChat.swift: one Inbox result, open to read and to reply to.
 * Reading doesn't attach: the run's messages come from its stored session. The first reply attaches
 * to that session and carries the run on as a chat, as Hermes's own apps do: Hermes turns a finished
 * run into an ordinary chat on its first message. The reply streams here; the Bot's own chat isn't
 * touched. Approvals the reply asks for aren't shown here; another app can answer them.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { describeError } from '@/gateway/errors'
import { ThreadState } from '@/model/chat/threadState'
import { Observable } from '@/model/observable'
import type { InboxBackend, InboxResult } from '@/model/routines/inbox'

export type InboxChatPhase = 'loading' | 'ready' | 'failed'

export class InboxChat extends Observable {
  state = new ThreadState()
  phase: InboxChatPhase = 'loading'
  failure: string | null = null
  /** Why the last reply didn't go, until the next one. */
  problem: string | null = null
  /** Attaching or sending a reply. */
  isSending = false
  /** The live session once a reply attached to it. */
  sessionId: string | null = null

  constructor(
    readonly result: InboxResult,
    private readonly backend: InboxBackend
  ) {
    super()
  }

  /** Whether a reply can go: the run has ended, and nothing is running in it now. */
  get canReply(): boolean {
    return !this.result.running && this.phase === 'ready' && !this.state.isRunning && !this.isSending
  }

  /** Reads the run's messages. While a reply is attached, its live state wins. */
  async load() {
    if (this.sessionId !== null) return
    try {
      const history = await this.backend.messages(this.result)
      if (this.sessionId !== null) return
      this.state = ThreadState.fromHistory(history, this.result.running)
      this.phase = 'ready'
      this.failure = null
    } catch (error) {
      if (this.phase !== 'ready') {
        this.phase = 'failed'
        this.failure = describeError(error)
      }
    }
    this.changed()
  }

  /** Replies in the run's session, attaching to it first. */
  async reply(draft: string) {
    const text = draft.trim()
    if (!this.canReply || text === '') return
    this.isSending = true
    this.problem = null
    this.changed()
    try {
      if (this.sessionId === null) {
        const opened = await this.backend.attach(this.result)
        this.sessionId = opened.sessionId
        this.state = ThreadState.fromHistory(opened.history, opened.running, opened.inflight)
        if (opened.running) {
          this.problem = 'It’s still running. Reply when it’s done.'
          return
        }
      }
      const session = this.sessionId
      this.state.sendLocally(text)
      this.changed()
      const answer = await this.backend.submit(text, session)
      // The demo's answer; a gateway's arrives as events.
      if (answer !== null) this.state.apply({ type: 'message.complete', session_id: session, payload: { text: answer } } as GatewayEvent)
    } catch (error) {
      this.state.endTurnLocally()
      this.problem = `Couldn’t send: ${describeError(error)}`
    } finally {
      this.isSending = false
      this.changed()
    }
  }

  apply(event: GatewayEvent) {
    this.state.apply(event)
    this.changed()
  }

  /** The socket dropped. A reply under way is shown as stopped; the next reply attaches again. */
  detached() {
    if (this.sessionId === null) return
    this.sessionId = null
    if (this.state.isRunning) this.state.endTurnLocally()
    this.changed()
  }

  close() {
    const session = this.sessionId
    if (session === null) return
    this.sessionId = null
    void this.backend.detach(session)
  }
}
