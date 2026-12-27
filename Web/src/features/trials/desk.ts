/**
 * How Usual Bot Desktop's other windows (Trials, the ⌥Space panel, push to talk's pill) talk with
 * the main one. The main window's page has the one connection to the gateway and the one record of
 * the trials; the others show what it tells them and ask it to do things. They're all pages of one
 * address, so a `BroadcastChannel` reaches them without the app in between.
 */
import type { PushToTalkPhase } from '@/model/voice/pushToTalk'
import type { TrialRun, Verdict } from '@/model/watch/trials'
import type { DesktopWaitingRow } from '@shared/desktopTrials'

export interface PanelBot {
  id: string
  name: string
  isRoom: boolean
  isMain: boolean
  tint?: string
  /** Its own picture, a data URL. */
  picture: string | null
}

export interface PanelState {
  signedIn: boolean
  online: boolean
  /** The gateway in use, by its ID. */
  gateway: string | null
  /** In the sidebar's order. */
  bots: PanelBot[]
  waiting: DesktopWaitingRow[]
  working: Array<{ path: string; name: string; title: string }>
}

/** The panel's last message and what came back. */
export type PanelReply =
  | { state: 'opening' }
  | { state: 'waiting' }
  /** The Bot is still on something else; this comes next. */
  | { state: 'behind' }
  | { state: 'arriving' | 'done'; text: string }
  /** Kept in the chat until Usual Bot reconnects. */
  | { state: 'held' }
  | { state: 'needsYou' }
  | { state: 'failed'; words: string }

export interface PillState {
  phase: PushToTalkPhase
  recipientName: string
  words: string
  levels: number[]
  listeningProblem: string | null
  keyName: string
}

export type ToMain =
  | { to: 'main'; do: 'hello' }
  | { to: 'main'; do: 'send'; id: string; bot: string; text: string; pictures: Array<{ name: string; data: Blob }> }
  | { to: 'main'; do: 'startTrial'; trial: string }
  | { to: 'main'; do: 'mark' }
  | { to: 'main'; do: 'endTrial'; verdict: Verdict | null; note: string }

export type FromMain =
  | { to: 'others'; is: 'panel'; panel: PanelState }
  | { to: 'others'; is: 'reply'; id: string; path: string; reply: PanelReply }
  | { to: 'others'; is: 'trials'; runs: TrialRun[] }
  | { to: 'others'; is: 'pill'; pill: PillState }

const name = 'usualbot.desk'

/** This window's end of it. `side` is who it is, so each hears only what's meant for it. */
export function openDesk<Side extends 'main' | 'others'>(side: Side, heard: (message: Side extends 'main' ? ToMain : FromMain) => void) {
  const channel = new BroadcastChannel(name)
  channel.onmessage = (event: MessageEvent<ToMain | FromMain>) => {
    if (event.data?.to === side) heard(event.data as never)
  }
  return {
    say: (message: Side extends 'main' ? FromMain : ToMain) => channel.postMessage(message),
    close: () => channel.close()
  }
}
