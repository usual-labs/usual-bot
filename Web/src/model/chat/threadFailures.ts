/**
 * Port of HermesKit/Chat/ChatThread+Failures.swift: what to do about a turn that ended without a
 * whole reply (`TurnFailure`), and about one the gateway lost (`LostTurn`). A mixin of `ChatThread`.
 */
import { describeError } from '@/gateway/errors'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { LostTurn } from '@/model/chat/lostTurn'
import { goalStep } from '@/model/chat/gatewayTurn'
import { editableText } from '@/model/chat/threadEdit'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { failureAction, hermesPage, type TurnFailure } from '@/model/chat/turnFailure'

/** Hermes's plain continue turn, which Hermes's own apps send to carry on a cut-off reply. */
export const carryOnText = 'continue'

export class ThreadFailures {
  /**
   * Your message the failed turn answered, when it was one: Try Again sends it again. A turn Hermes
   * started itself (a routine's result, another Bot's message, a goal's next step) has none.
   */
  get failedMessage(): TranscriptItem | null {
    const thread = this as unknown as ChatThread
    const failure = thread.state.failure
    const last = thread.lastSent
    if (!failure || !last) return null
    const items = thread.state.items
    const index = items.findIndex((item) => item.id === last.id)
    if (index < 0) return null
    const after = items.slice(index + 1)
    if (!after.some((item) => item.id === failure.noticeId)) return null
    const startedByHermes = after.some(({ content }) => ['result', 'routine', 'botMessage', 'botAnswer'].includes(content.kind) || (content.kind === 'notice' && content.text === goalStep))
    return startedByHermes ? null : last
  }

  /** Why the failure's button can't run right now, in words; `null` when it can. */
  get failureActionUnavailable(): string | null {
    const thread = this as unknown as ChatThread
    const failure = thread.state.failure
    if (!failure) return null
    const noMessage = 'There’s no message to send again. Write a new one.'
    const action = failureAction(failure)
    switch (action?.kind) {
      case 'signInAgain':
      case 'updateKey':
        if (thread.hermesPage(failure) !== null) return null
        return thread.failedMessage === null ? noMessage : thread.tryAgainUnavailable
      // Where Hermes has no Model page, the card offers Try Again instead; where it has one, the card doesn't ask.
      case 'setUpModel':
      case 'tryAgain':
        return thread.failedMessage === null ? noMessage : thread.tryAgainUnavailable
      case 'tryAgainAt':
        // It goes later, so being offline or busy now doesn't matter.
        return thread.failedMessage === null ? noMessage : null
      case 'switchModel':
        return thread.modelSwitchUnavailable
      case 'carryOn':
        return thread.canSend ? null : 'Not connected to the gateway. Try again once it’s back.'
      default:
        return null
    }
  }

  /** The page in Hermes's own Webapp where a sign-in or key is fixed. The demo's opens its made-up address, as the Mac's demo does. */
  hermesPage(this: ChatThread, failure: TurnFailure): string | null {
    const address = this.context.gatewayAddress?.()
    return address ? hermesPage(failure, address) : null
  }

  /** Sends your message again, for the reply the failed turn didn't give. A message Hermes stored is taken back first, the way Edit does, so it isn't in the chat twice. */
  async tryAgainAfterFailure(this: ChatThread) {
    this.cancelRetryAtReset()
    const message = this.failedMessage
    if (!this.state.failure || !message || this.tryAgainUnavailable !== null) return
    const text = editableText(message)
    if (this.state.failure.keepsMessage) await this.editMessage(message, text)
    else this.send(text)
  }

  /** Asks the Bot to go on from where its reply stopped. */
  carryOn(this: ChatThread) {
    if (!this.canSend && !this.isDemo) return
    this.cancelRetryAtReset()
    this.send(carryOnText)
  }

  /** Hides the card; the notice it stood for stays. */
  dismissFailure(this: ChatThread) {
    this.cancelRetryAtReset()
    this.state.clearFailure()
    this.update()
  }

  /** Tries the failed turn again by itself at `date` (ms), when the provider said its limit lifts. While this page is open. */
  tryAgainAt(this: ChatThread, date: number) {
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryAt = date
    this.retryTimer = setTimeout(
      () => {
        this.retryAt = null
        this.retryTimer = null
        this.update()
        // Offline or busy then: the card stays, now with Try Again.
        if (this.state.failure?.reason.kind === 'limit') void this.tryAgainAfterFailure()
      },
      Math.max(0, date - Date.now()) + 5000
    )
    this.update()
  }

  cancelRetryAtReset(this: ChatThread) {
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    if (this.retryAt === null) return
    this.retryAt = null
    this.update()
  }

  /** Lets go of a turn the gateway lost, so the queue behind it runs. It doesn't run it again: send it again yourself if you still want an answer. */
  async discardLostTurn(this: ChatThread, turn: LostTurn) {
    const without = () => this.lostTurns.filter((lost) => lost.id !== turn.id)
    if (this.isDemo) {
      this.lostTurns = without()
      return this.update()
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    this.discarding.add(turn.id)
    this.lostTurns = without()
    this.update()
    try {
      await link.request('prompt.resolve_unknown', { session_id: sessionId, admission_id: turn.id, ...(turn.generation === null ? {} : { execution_generation: turn.generation }) })
    } catch (error) {
      this.discarding.delete(turn.id)
      this.lostTurns = [turn, ...without()]
      this.notice(`Couldn’t discard the lost reply: ${describeError(error)}`)
    }
  }

  /** Why this chat's model can't be switched now; `null` when it can. */
  get modelSwitchUnavailable(): string | null {
    const thread = this as unknown as ChatThread
    if (!thread.model) return 'Hermes hasn’t said which model this chat uses yet.'
    return thread.canSend ? null : 'Not connected to the gateway. Try again once it’s back.'
  }

  /** A turn ended: a retry waiting for a limit that's no longer on screen is let go. */
  cancelRetryIfStale(this: ChatThread) {
    if (this.retryAt === null || this.state.failure?.reason.kind === 'limit') return
    this.cancelRetryAtReset()
  }
}
