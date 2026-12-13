/**
 * Port of HermesKit/Chat/ChatThread+Computer.swift: the card for a reply that asks you to do a step
 * on the Bot's computer (`computerAsk.ts`). A mixin of `ChatThread`.
 */
import type { ChatThread } from '@/model/chat/ChatThread'
import type { ComputerAsk } from '@/model/screen/computerAsk'

export const computerDoneText = 'I’m done on your computer. Please carry on.'

export class ThreadComputer {
  /** The newest reply asks you to do a step on the Bot's computer, and the computer is there to open; `null` once you skip it, send anything, or the screen goes off. */
  get computerAsk(): ComputerAsk | null {
    const thread = this as unknown as ChatThread
    const ask = thread.sidebar.computerAsk ?? null
    return thread.computerReady && ask !== null && ask.id !== thread.skippedComputerAsk ? ask : null
  }

  /** Puts the card away without telling the Bot. Nothing is sent. */
  skipComputerAsk(this: ChatThread) {
    this.skippedComputerAsk = this.sidebar.computerAsk?.id ?? null
    this.update()
  }

  /** You did the step: tells the Bot to carry on, as Hermes's guide says to. The view hands the computer back first if you hold it. */
  finishComputerAsk(this: ChatThread) {
    if (this.computerAsk === null || (!this.canSend && !this.isDemo)) return
    this.skippedComputerAsk = this.sidebar.computerAsk?.id ?? null
    this.send(computerDoneText)
  }

  /** Whether the Bot's computer is on and can be opened, from the screen. */
  setComputerReady(this: ChatThread, ready: boolean) {
    if (ready === this.computerReady) return
    this.computerReady = ready
    this.update()
  }
}
