import { type NativeModule, requireOptionalNativeModule } from 'expo'

/** What you typed on a Bot's notification. Times are milliseconds since 1970. */
export interface TypedAnswer {
  id: string
  gateway: string
  chat: string
  /** The Bot's name, as the notification had it. */
  name: string
  text: string
  at: number
  /** What to count from: when iOS began to start the app for this answer, or when it was typed. */
  since: number
}

/** When each thing happened to an answer, for the ones that did. */
export interface AnswerSteps {
  /** The app's code was running. */
  code?: number
  /** The answer was kept on this phone. */
  kept?: number
  /** The gateway was connected. */
  connected?: number
  /** The chat was ready to send in. */
  ready?: number
  /** The gateway had the answer. */
  taken?: number
}

/** An answer as the phone noted it; what was typed isn't in it. */
export interface AnswerRecord {
  id: string
  name: string
  at: number
  since: number
  /** When the app had launched. */
  launch: number
  /** The app had a window, though maybe not on screen. */
  hadWindow: boolean
  /** The app's code wasn't running, so the answer started it. */
  startedCode: boolean
  steps?: AnswerSteps
  /** When the phone was told how it went, and in which words. */
  end?: number
  outcome?: string
}

/** Something iOS asked the app to do with no screen open: a Shortcut or Siri. */
export interface Work {
  id: string
  kind: string
  at: number
  /** iOS stops waiting then. */
  until: number
  fields: Record<string, string>
}

/** A notification the app shows itself. Another of the same `tag` takes its place. */
export interface OwnNote {
  tag: string
  title: string
  /** A line of its own under the title: the gateway's name, the room's, the task's. */
  subtitle?: string
  body: string
  isSilent: boolean
  /** What can be answered on it. */
  category?: 'usualbot.message' | 'usualbot.approval' | 'usualbot.approval.deny' | 'usualbot.question'
  /** A question's, when they fit as buttons. */
  choices?: string[]
  gateway: string
  chat: string
  /** The chat's. */
  name: string
  prompt?: string
  kind?: string
  /** The Bot that says it and its picture, a file: for a message. */
  sender?: string
  picture?: string
}

export interface ShownNote {
  tag: string
  gateway?: string
  chat?: string
  kind?: string
  prompt?: string
}

declare class NotificationAnswers extends NativeModule<{ onAnswer: () => void; onWork: () => void; onTap: () => void }> {
  /** Asks to show notifications, the first time. `false` when you've said no. */
  allow(): Promise<boolean>
  permission(): Promise<'notDetermined' | 'denied' | 'authorized'>
  show(note: OwnNote): Promise<void>
  /** Every notification of the app's still there, pushed ones too. */
  shown(): Promise<ShownNote[]>
  remove(tags: string[]): Promise<void>
  /** The chat in front of you, whose notifications don't show. */
  reading(gateway: string, chat: string | null): Promise<void>
  /** Posts a notification with Reply on it, `seconds` from now, also when the app is closed by then. */
  post(note: { gateway: string; chat: string; name: string; body: string; seconds: number }): Promise<void>
  /** The next answer nobody has taken yet. */
  take(): Promise<TypedAnswer | null>
  /** Says how an answer went, in a notification, and lets iOS put the app back to sleep. */
  finish(id: string, title: string, body: string, steps: AnswerSteps): Promise<void>
  /** The chat of the notification you tapped, once. */
  takeTapped(): Promise<{ gateway: string; chat: string; name: string } | null>
  /** The next thing nobody has taken yet. */
  takeWork(): Promise<Work | null>
  finishWork(id: string, answer: Record<string, string>, problem: string | null): Promise<void>
  /** The last answers, newest first. */
  records(): Promise<AnswerRecord[]>
}

/** `null` in the tests, and in a build from before it was added. */
export const native = requireOptionalNativeModule<NotificationAnswers>('NotificationAnswers')
