/**
 * Port of HermesKit/Stores/AppModel+AskHermes.swift's `MainBotState`, `mainBotTerminal` and
 * `prepareAskHermes`, and AppModel+BringOver.swift's `mainBot`, `sendToMainBot` and
 * `bringOverProblem`: the main Bot (the `default` profile), which does the setup the app has no
 * screen for in its chat.

 */
import { type Attachment } from '@/model/chat/attachment'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type Contact, isMainBot } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

export type MainBotState =
  | { kind: 'ready'; bot: Contact }
  /** Paused (`pausing.ts`): messages still reach it, but Bring Over waits for Resume. */
  | { kind: 'paused'; bot: Contact }
  /** Out of the sidebar, so its chat can't open: Show puts it back. */
  | { kind: 'hidden'; bot: Contact }
  | { kind: 'missing' }

export function mainBotState(gateway: GatewayModel): MainBotState {
  const listed = gateway.contacts.find(isMainBot)
  if (listed) return listed.pausedSince === undefined ? { kind: 'ready', bot: listed } : { kind: 'paused', bot: listed }
  const hidden = gateway.hiddenBots.find(isMainBot)
  return hidden ? { kind: 'hidden', bot: hidden } : { kind: 'missing' }
}

/** The main Bot, hidden or not. */
export function mainBot(gateway: GatewayModel): Contact | null {
  return gateway.contacts.find(isMainBot) ?? gateway.hiddenBots.find(isMainBot) ?? null
}

/** What's in the way of a Bring Over, in a sentence with the one thing to do; null when ready. */
export function bringOverProblem(state: MainBotState): string | null {
  switch (state.kind) {
    case 'ready':
      return null
    case 'paused':
      return `${state.bot.name}, your main Bot, is paused. Resume it to bring Bots over.`
    case 'hidden':
      return `${state.bot.name}, your main Bot, is hidden. Show it to bring Bots over.`
    case 'missing':
      return 'Your main Bot isn’t in your list yet. Check again in a moment.'
  }
}

/** Where the main Bot's commands run, once its chat has said (`session.info`); null until then. */
export function mainBotTerminal(gateway: GatewayModel): string | null {
  const bot = gateway.contacts.find(isMainBot)
  return bot ? (gateway.existingThread(bot.id)?.terminalBackend ?? null) : null
}

/** Opens the main Bot's chat, so it says where its commands run. */
export function prepareMainBot(gateway: GatewayModel) {
  const bot = gateway.contacts.find(isMainBot)
  if (!bot) return
  const thread = gateway.thread(bot)
  if (!thread.isOpening && !thread.isAttached) gateway.openThread(bot)
}

/**
 * The demo's main Bot answers some messages with a script of its own (`src/demo/setup.ts`,
 * `src/demo/bringOver.ts`). Each returns whether it took the message.
 */
export const demoMainBotSends: Array<(gateway: GatewayModel, thread: ChatThread, text: string, files: Attachment[]) => boolean> = []

/**
 * Sends `text`, and any files, to the main Bot's chat as its message box would: queued behind a
 * running reply, after waiting up to 20 s for the chat to open. Resolves to the Bot, whose chat the
 * caller opens. Throws an Error whose message is words to show. Ask Hermes sends to a paused main
 * Bot too (`evenPaused`), as messages still reach it; Bring Over waits for Resume.
 */
export async function sendToMainBot(gateway: GatewayModel, text: string, files: Attachment[] = [], { evenPaused = false } = {}): Promise<Contact> {
  const state = mainBotState(gateway)
  if (state.kind !== 'ready' && !(evenPaused && state.kind === 'paused')) throw new Error(bringOverProblem(state) ?? '')
  const bot = state.bot
  if (!gateway.isDemo && gateway.linkState.kind !== 'online') throw new Error('You’re offline. Try again once Hermes is back.')
  const thread = gateway.thread(bot)
  const deadline = Date.now() + 20_000
  while (!thread.canSend) {
    if (thread.phase === 'failed') throw new Error(`${bot.name}’s chat didn’t open: ${thread.failure ?? 'Try again.'}`)
    if (Date.now() >= deadline) throw new Error(`${bot.name}’s chat didn’t open. Try again in a moment.`)
    if (!thread.isOpening && !thread.isAttached) gateway.openThread(bot)
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  if (gateway.isDemo && demoMainBotSends.some((play) => play(gateway, thread, text, files))) return bot
  if (files.length > 0) {
    if (!(await thread.sendWithAttachments(text, files))) throw new Error(`The files didn’t reach ${bot.name}. Try again.`)
  } else if (thread.canQueue) {
    thread.enqueue(text)
  } else {
    thread.send(text)
  }
  return bot
}
