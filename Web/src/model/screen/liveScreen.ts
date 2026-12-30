/**
 * The Bot's screen at the end of its chat (Settings › Labs): while a reply uses the computer or the browser,
 * and after a reply that asks you to do a step there. What it shows and when is decided here; each app draws it.
 */
import type { ThreadState } from '@/model/chat/threadState'
import { type ComputerAsk, usesScreen } from '@/model/screen/computerAsk'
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

/**
 * Whose picture to show, or `null` for none. Hermes browses with your real profile first, which the plugin
 * shows; any other browser of its own opens on the Bot's computer, when that's on. A browser in the cloud, or
 * one with no window, has no picture anywhere.
 */
export function liveScreenOf({ ask, used, still, browser }: { ask: ComputerAsk | null; used: BotMachine | null; still: ScreenStill; browser: BotBrowser }): BotMachine | null {
  const computer = still.offersHandoff ? 'computer' : null
  if (ask) return computer
  if (used === 'browser' && browser.isAvailable) return 'browser'
  return used === null ? null : computer
}
