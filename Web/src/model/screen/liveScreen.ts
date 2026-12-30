/**
 * The Bot's screen at the end of its chat (Settings › Labs): while a reply uses the computer or the browser,
 * after a reply that asks you to do a step there, and the browser's last page until your next message. What it shows and when is decided here; each app draws it.
 */
import type { ThreadState } from '@/model/chat/threadState'
import { type ComputerAsk, startsAskTurn, usesScreen } from '@/model/screen/computerAsk'
import type { BotBrowser } from '@/model/screen/botBrowser'
import type { ScreenStill } from '@/model/screen/screenStill'
import type { BotMachine } from '@/model/screen/setUpAsk'

/** How often the picture in a chat is new: often enough to follow, and a small part of the live view's data. */
export const liveScreenMs = 2_000

/** The screen tool the running reply used last: it stays while the reply does other things in between, so the card doesn't come and go. */
export function screenInUse({ items, isRunning, turnStartIndex }: Pick<ThreadState, 'items' | 'isRunning' | 'turnStartIndex'>): { machine: BotMachine; step: string } | null {
  if (!isRunning) return null
  for (let at = items.length - 1; at >= 0; at--) {
    const { content } = items[at]
    // A chat attached again mid-reply has the steps from before that just above where the reply now starts.
    if (at < turnStartIndex && content.kind !== 'activity') return null
    if (content.kind !== 'activity') continue
    const step = content.steps.findLast(({ name }) => usesScreen(name))
    if (step) return { machine: step.name === 'computer_use' ? 'computer' : 'browser', step: step.id }
  }
  return null
}

/** Whether the step `step` is of the newest reply, running or done. */
export function isOfNewestReply({ items, isRunning, turnStartIndex }: Pick<ThreadState, 'items' | 'isRunning' | 'turnStartIndex'>, step: string | null): boolean {
  if (step === null) return false
  for (let at = items.length - 1; at >= 0; at--) {
    const { content } = items[at]
    if (content.kind === 'activity' && content.steps.some(({ id }) => id === step)) return true
    // What you add while it works is a message too, but starts no reply.
    if (startsAskTurn(items[at]) && !(isRunning && at >= turnStartIndex)) return false
  }
  return false
}

/**
 * Whose picture to show, or `null` for none. Hermes browses with your real profile first, which the plugin
 * shows; any other browser of its own opens on the Bot's computer, when that's on, and out of sight otherwise,
 * where the plugin finds it once it's open. A browser in the cloud has no picture anywhere. `isWatched`: the
 * small picture is of the newest reply's browser.
 */
export function liveScreenOf({ ask, used, still, browser, glimpse, isWatched }: { ask: ComputerAsk | null; used: BotMachine | null; still: ScreenStill; browser: BotBrowser; glimpse: BotBrowser; isWatched: boolean }): BotMachine | null {
  const computer = still.offersHandoff ? 'computer' : null
  if (ask && computer) return computer
  if (used === 'browser' && browser.isAvailable) return 'browser'
  if (used !== null && computer) return computer
  if (used === 'computer' || !isWatched) return null
  return used === 'browser' || glimpse.frame !== null ? 'browser' : null
}
