/**
 * The part of the page's bridge to Usual Bot Desktop that the trials added (docs/agents/desktop.md ›
 * Trials): the log, the Trials window, the ⌥Space panel, push to talk from other apps, the menu bar
 * item, and what macOS adds around an app. The rest is in `desktop.ts`.
 */

/** Which of the app's windows a page is in. The main one is never closed, only hidden, and has the app's one connection. */
export type DesktopWindowKind = 'main' | 'chat' | 'trials' | 'quick' | 'talk'

/** A line of the log (`Web/src/model/watch/watch.ts`): what happened and how long it took, never what was said. */
export interface DesktopLogLine {
  at: number
  event: string
  fields: Record<string, number | string | boolean | null | undefined>
}

/** The keys push to talk can be held on: modifiers alone, which Electron's own shortcuts can't be. */
export type DesktopTalkKey = 'rightOption' | 'rightCommand' | 'rightControl' | 'fn'

/** Whether a key can be heard in other apps, and what's missing when it can't. */
export type DesktopTalkStatus = 'off' | 'watching' | 'needsPermission' | 'noHelper'

/** What macOS has to allow, asked for only when you first use the part that needs it. */
export type DesktopPermission = 'accessibility' | 'inputMonitoring' | 'screenRecording'

export type DesktopGrab =
  /** The text selected in the app that was in front, or a PNG of its window. `app` is that app's name. */
  | { kind: 'text'; text: string; app: string | null }
  | { kind: 'picture'; png: Uint8Array; app: string | null }
  | { kind: 'needs'; permission: DesktopPermission; asked: boolean }
  /** `nothing`: no app was in front, or nothing was selected. */
  | { kind: 'failed'; why: 'nothing' | 'gone' | 'noHelper' | 'failed' }

/** For the menu bar item and the widget. Bots' names stay in the app and in its own folder: never in the log. */
export interface DesktopGlance {
  signedIn: boolean
  online: boolean
  /** What waits on you, and which Bots are working: a chat's address in the page and a line for it. */
  waiting: Array<{ path: string; name: string; title: string }>
  working: Array<{ path: string; name: string; title: string }>
}

/** What another part of macOS handed the app: the Share menu, or a Shortcut. */
export interface DesktopIncoming {
  from: 'share' | 'shortcut'
  text: string
  files: Array<{ name: string; data: Uint8Array }>
  /** Send it without asking who to: a Shortcut that named a Bot. */
  bot: string | null
}

export interface DesktopExtras {
  packaged: boolean
  opensAtLogin: boolean
  /** macOS wants you to allow it in System Settings › General › Login Items. */
  loginNeedsApproval: boolean
  /** The Share, widget and Shortcuts extensions are inside this app. */
  extensions: string[]
  /** The folder the app and its extensions share, which only an app signed with a certificate has. */
  shared: boolean
}

export type DesktopUpdate =
  | { state: 'off'; why: 'noFeed' | 'notPackaged' }
  | { state: 'idle' | 'checking' | 'none' | 'downloading' }
  | { state: 'ready'; version: string }
  | { state: 'failed'; words: string }

type Stop = () => void

/** `window.usualBotDesktop.trials`, from Desktop/src/preload.cts. */
export interface DesktopTrials {
  readonly window: DesktopWindowKind

  // The log
  log(lines: DesktopLogLine[]): void
  /** The app's own lines and the other windows', for the main window to measure a running trial with. */
  onLines(handler: (lines: DesktopLogLine[]) => void): Stop
  showLog(): void

  // The Trials window
  readRuns(): Promise<string | null>
  writeRuns(text: string): void
  /** Which trial runs, so the menu bar item can name it and the key to mark a moment works. */
  setRunning(trial: { number: number; title: string } | null): void
  onMark(handler: () => void): Stop

  // The ⌥Space panel
  /** The panel opened. `front` is the app you were in, when the helper could tell. */
  onPanel(handler: (opened: { front: string | null; key: string | null }) => void): Stop
  /** The panel drew what it opened with: the end of "how long did it take". */
  panelDrawn(): void
  closePanel(): void
  sizePanel(height: number): void
  grab(what: 'text' | 'picture'): Promise<DesktopGrab>
  /** Has macOS ask, or opens its settings when it already did. */
  allow(permission: DesktopPermission): Promise<boolean>
  /** Shows the main window at an address of the page's. */
  open(path: string): void
  onOpen(handler: (path: string) => void): Stop

  // Push to talk in other apps
  chooseTalkKey(key: DesktopTalkKey | null): Promise<DesktopTalkStatus>
  onTalk(handler: (step: 'begin' | 'release' | 'cancel') => void): Stop
  /** The pill shows while there's something to say; the page isn't slowed down meanwhile. */
  setTalking(on: boolean): void

  // Around the app
  setGlance(glance: DesktopGlance): void
  /** The page is ready for what was shared, now and later. */
  onIncoming(handler: (item: DesktopIncoming) => void): Stop
  extras(): Promise<DesktopExtras>
  setOpensAtLogin(on: boolean): Promise<DesktopExtras>
  update(): Promise<DesktopUpdate>
  checkForUpdate(): void
  installUpdate(): void
  onUpdate(handler: (update: DesktopUpdate) => void): Stop
}
