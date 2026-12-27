/**
 * Port of HermesKit/Chat/ChatThread+Restart.swift. A mixin of `ChatThread`.
 *
 * `/restart` in a chat. Hermes runs it only in a messaging app's chat (`gateway_only`): from Usual
 * Bot's, Hermes would hand it to the Bot as words, or refuse it. A Bot can't restart the Hermes it
 * runs on either, so the messages drafted for a Bot ask you to send it (`botRestart.ts`), and Usual
 * Bot runs it itself. Hermes's own drains running replies first; this one stops them, so when any are
 * running it says so and waits for `/restart` again.
 *
 * Only typed in a chat's message box (`sendFromBox`), and only alone: `send` itself, which shared
 * text, push to talk, calls and Bots' widget pages go through, sends it as words.
 */
import type { ChatThread } from '@/model/chat/ChatThread'

/** What `/restart` needs from the app: how many replies and routines are running, and the same restart as Settings' Restart. */
export interface HermesRestarter {
  /** `null` when Hermes doesn't say. */
  runningWork(): Promise<number | null>
  restart(): Promise<RestartOutcome>
  /** A restart is under way, from any chat or Settings. */
  isRestarting(): boolean
}

export type RestartOutcome =
  | { kind: 'restarted' }
  /** One is under way already, from this chat or elsewhere. */
  | { kind: 'alreadyRestarting' }
  /** This Hermes has no restart route. */
  | { kind: 'cantFromHere' }
  | { kind: 'failed'; problem: string }

/** How long a second `/restart` counts as the answer to the first's warning. Any other message sent ends it sooner. */
export const restartArmedForMs = 120_000

export const isRestartCommand = (text: string) => text.trim() === '/restart'

/** `null` when Hermes didn't say how many are running. */
export function restartWarning(running: number | null): string {
  if (running === null) return 'A restart stops replies still running. Send /restart again to restart.'
  return `${running} ${running === 1 ? 'reply' : 'replies'} still running, which a restart stops. Send /restart again to restart anyway.`
}

export class ThreadRestart {
  /**
   * What you send from a chat's message box: `/restart` alone restarts Hermes, everything else goes as
   * `send`. Not only once the chat's session is open: the restart doesn't use it, and `send` would
   * hold it for later and then hand it to Hermes, which refuses it.
   */
  sendFromBox(this: ChatThread, text: string) {
    if (!isRestartCommand(text) || !this.context.restarter?.()) return this.send(text)
    this.dropOpening()
    this.noteSent()
    void this.runRestart()
  }

  async runRestart(this: ChatThread) {
    const restarter = this.context.restarter?.()
    if (!restarter) return
    // Not your message, nor the chat's preview: nothing went to the Bot.
    this.notice('You asked Hermes to restart.')
    if (restarter.isRestarting()) return this.notice('Already restarting.')
    const armed = this.restartArmedAt !== null && Date.now() - this.restartArmedAt < restartArmedForMs
    this.restartArmedAt = null
    if (!armed) {
      const running = await restarter.runningWork()
      if (running !== 0) {
        this.restartArmedAt = Date.now()
        return this.notice(restartWarning(running))
      }
    }
    this.notice('Restarting Hermes. Your chats reconnect when it’s back.')
    const outcome = await restarter.restart()
    switch (outcome.kind) {
      case 'restarted':
        return this.notice('Hermes restarted.')
      case 'alreadyRestarting':
        return this.notice('Already restarting.')
      case 'cantFromHere':
        return this.notice('Usual Bot can’t restart this Hermes. Restart it where it runs.')
      case 'failed':
        return this.notice(outcome.problem)
    }
  }
}
