/**
 * How Usual Bot Desktop's other windows (Trials, the ⌥Space panel, push to talk's pill) talk with
 * the main one. The main window's page has the one connection to the gateway and the one record of
 * the trials; the others show what it tells them and ask it to do things. They're all pages of one
 * address, so a `BroadcastChannel` reaches them without the app in between.
 */
import type { PushToTalkPhase } from '@/model/voice/pushToTalk'
import type { TrialRun, Verdict } from '@/model/watch/trials'
import type { ApprovalChoice, ApprovalPrompt, ClarifyPrompt } from '@/model/chat/prompts'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { DesktopWaitingAnswer, DesktopWaitingRow } from '@shared/desktopTrials'

export interface PanelBot {
  id: string
  /** Its chat's address in the page. */
  path: string
  name: string
  isRoom: boolean
  isMain: boolean
  /** What it's for, under its name. */
  about?: string
  tint?: string
  /** Its own picture, a data URL. */
  picture: string | null
}

export interface PanelState {
  signedIn: boolean
  online: boolean
  /** The gateway in use, by its ID. */
  gateway: string | null
  isDemo: boolean
  /** In the sidebar's order. */
  bots: PanelBot[]
  waiting: DesktopWaitingRow[]
  working: Array<{ path: string; name: string; title: string }>
}

/** What came of a message from the panel. */
export type PanelSending =
  /** It waits for its chat to open. */
  | { state: 'opening' }
  /** Its pictures and long pastes are going up. */
  | { state: 'uploading' }
  /** It went. Offline it's in the chat, to go once Usual Bot reconnects, and `words` say so. */
  | { state: 'sent'; words?: string }
  /** It didn't go and is back in the box, with why. */
  | { state: 'stays'; words: string }

/** The conversation started from the panel: what came since the first message sent there. */
export interface PanelAnswer {
  bot: string
  /** The chat's address in the page. */
  path: string
  /** The Bot's profile, which its files are read from. */
  profile: string | null
  items: TranscriptItem[]
  /** A room's: each member's name. */
  authors: Record<string, string>
  /** The words still being written. */
  draft: string
  /** "Working", "Typing" or who is replying. */
  working: string | null
  approvals: Array<{ prompt: ApprovalPrompt; asker: string }>
  questions: ClarifyPrompt[]
  /** What else it waits for, answered in its chat. */
  others: string[]
  /** A reply that failed: what happened, and Hermes's own words. */
  failure: { title: string; detail: string | null } | null
  /** Still answering, or waiting on you: opening the panel again shows it. */
  isAnswering: boolean
}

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
  | { to: 'main'; do: 'send'; id: string; bot: string; text: string; files: Array<{ name: string; data: Blob }> }
  /** Takes back a message that waits for its chat to open. */
  | { to: 'main'; do: 'takeBack'; id: string }
  /** The panel is writing a new message: the last conversation goes on in its chat alone. */
  | { to: 'main'; do: 'newMessage' }
  /** A row of "Waiting on you", answered there. */
  | { to: 'main'; do: 'answerRow'; answer: DesktopWaitingAnswer }
  /** A card in the conversation, answered there; no `answers` skips a question. */
  | { to: 'main'; do: 'answerApproval'; id: string; choice: ApprovalChoice }
  | { to: 'main'; do: 'answerQuestion'; id: string; answers: Record<string, string[]> | null }
  | { to: 'main'; do: 'startTrial'; trial: string }
  | { to: 'main'; do: 'mark' }
  | { to: 'main'; do: 'endTrial'; verdict: Verdict | null; note: string }

export type FromMain =
  | { to: 'others'; is: 'panel'; panel: PanelState }
  | { to: 'others'; is: 'sending'; id: string; sending: PanelSending }
  | { to: 'others'; is: 'answer'; answer: PanelAnswer }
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
