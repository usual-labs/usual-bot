/**
 * What the Mac app gives its page around the chats: the log, the ⌥Space panel, push to talk from other
 * apps, the menu bar item, what macOS adds around an app, and updates. The rest of the bridge is in
 * `desktop.ts`.
 */

/** Which of the app's windows a page is in. The main one is never closed, only hidden, and has the app's one connection. */
export type DesktopWindowKind = 'main' | DesktopOwnWindow | 'quick' | 'talk'

/** What has a window of its own: a chat, a Bot's computer or browser, or another tab of a chat's side pane. */
export type DesktopOwnWindow = 'chat' | 'computer' | 'browser' | 'tab'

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

/** What the ⌥Space panel can add: the window that was in front, an area you drag out, or the text selected there. */
export type DesktopGrabKind = 'window' | 'area' | 'text'

export type DesktopGrab =
  /** The text selected in the app that was in front, or a PNG of its window; for an area, no app. */
  | { kind: 'text'; text: string; app: string | null }
  | { kind: 'picture'; png: Uint8Array; app: string | null }
  | { kind: 'needs'; permission: DesktopPermission; asked: boolean }
  /** You let go of it: Esc while picking an area. */
  | { kind: 'cancelled' }
  /** `nothing`: no app was in front, or nothing was selected. */
  | { kind: 'failed'; why: 'nothing' | 'gone' | 'noHelper' | 'failed'; app?: string | null }

/** A window or a screen to take a picture of. */
export interface DesktopView {
  id: string
  /** The window's title; "Whole Screen", or which one. */
  name: string
  kind: 'window' | 'screen'
  /** Its app's icon, a PNG data URL. */
  icon: string | null
}

/** What was picked in Apple's photo picker. */
export type DesktopPhotos =
  /** `data` is `null` for one over the most a file may be. `failed`: ones Photos couldn't give. */
  | { kind: 'picked'; files: Array<{ name: string; data: Uint8Array | null }>; failed: number }
  | { kind: 'cancelled' }
  | { kind: 'failed' }

/** For the menu bar item and the widget. Bots' names stay in the app and in its own folder: never in the log. */
export interface DesktopGlance {
  signedIn: boolean
  online: boolean
  /** What waits on you, and which Bots are working: a chat's address in the page and a line for it. */
  waiting: DesktopWaitingRow[]
  working: Array<{ chat?: string; path: string; name: string; title: string }>
}

/** One thing that waits on you, for the menu bar item to answer in place. */
export interface DesktopWaitingRow {
  id: string
  /** The chat's ID, for the widget's picture of it. */
  chat?: string
  path: string
  name: string
  title: string
  /** What an approval's command does, or what to know before acting. Only in the menu, never in the widget's file. */
  detail?: string
  action: 'approve' | 'retry' | 'open'
}

export interface DesktopWaitingAnswer {
  id: string
  choice: 'once' | 'deny' | 'retry'
}

/** Quick Message's key in any app (Desktop/src/mac/quickKey.ts), for Settings › General. */
export interface DesktopQuickKey {
  /** The key macOS gave the app, "⌥Space"; `null` while it's off or taken. */
  label: string | null
  isOn: boolean
  problem: string | null
}

export type DesktopQuickKeyChange =
  /** The recorder has the keyboard: the key is given up meanwhile. `keep` ends it with no new key. */
  | { to: 'recording' | 'keep' | 'off' | 'default' }
  /** Electron's spelling, such as `Control+Alt+B`, and the menu's. */
  | { to: 'combo'; accelerator: string; label: string }

/** What the Share menu handed the app. */
export interface DesktopIncoming {
  text: string
  files: Array<{ name: string; data: Uint8Array }>
  /** The chat picked for it, by ID, with its name and its gateway's ID: it's sent there. Without one, the app asks. */
  to: { chat: string; name: string; gateway: string } | null
}

/** Who there is to message, for the Share menu, Shortcuts and the widget: names and looks only, and never in the log. */
export interface DesktopRoster {
  signedIn: boolean
  gateway: string
  /** To tell it from the other one; `null` with one gateway. */
  gatewayName: string | null
  /** In the sidebar's order. */
  chats: Array<{ id: string; name: string; isRoom: boolean; tint: string }>
  /** Their IDs, the ones you message most first. */
  often: string[]
}

/** A Bot's avatar as the page draws it, a PNG each, by the Bot's ID. */
export type DesktopPictures = Record<string, { light: string; dark: string }>

/** What a Shortcut asks of the app (Desktop/extensions/Shortcuts). */
export interface DesktopAsk {
  id: string
  do: 'message' | 'ask' | 'open' | 'call' | 'routines' | 'runRoutine'
  gateway: string | null
  chat: string
  text: string
  routine: string
  /** Until when the shortcut waits, in ms since 1970. */
  until: number
}

/** `problem` and `words` are shown as they are. */
export type DesktopAnswer = { problem: string } | { words: string } | { routines: Array<{ id: string; name: string; bot: string; botName: string }> }

/** Settings › General's choices the Mac app keeps itself (Desktop/src/choices.ts). Each is on until turned off, but for betas. */
export interface DesktopChoices {
  /** Red lines under misspelled words, in every window. */
  spellCheck: boolean
  /** The menu bar item. Off, the Dock icon opens the app. */
  menuBar: boolean
  /** A downloaded update goes in by itself once you've been away a while, not only when you quit. */
  autoUpdate: boolean
  /** Versions that aren't out for everyone yet. An older app doesn't have it. */
  betas?: boolean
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

/** Settings › Privacy's lock (Desktop/src/mac/appLock.ts), the app's own: a page only covers itself and asks. */
export interface DesktopLock {
  isOn: boolean
  delay: DesktopLockDelay
  isLocked: boolean
  /** macOS is asking for Touch ID or the password now. */
  isAsking: boolean
  method: 'touchID' | 'password'
  /** This Mac has a login password; without one, Unlock opens without asking. */
  canAsk: boolean
}

/** Seconds away before it locks. */
export type DesktopLockDelay = 0 | 60 | 900 | 3600

export interface DesktopLockChange {
  /** Turning it off asks first. */
  isOn?: boolean
  delay?: DesktopLockDelay
}

export type DesktopUpdate =
  | { state: 'off'; why: 'noFeed' | 'notPackaged' }
  | { state: 'idle' | 'checking' | 'none' }
  /** `isAsked`: you chose Check for Updates, so it shows. The ones it finds by itself come quietly. */
  | { state: 'downloading'; version: string; isAsked?: boolean }
  /** `isBack`: this version was stopped, and the one before is ready to come back. */
  | { state: 'ready'; version: string; isBack: boolean }
  | { state: 'failed'; words: string }

type Stop = () => void

/** `window.usualBotDesktop.mac`, from Desktop/src/preload.cts. */
export interface DesktopMac {
  readonly window: DesktopWindowKind

  // The log
  log(lines: DesktopLogLine[]): void

  // The ⌥Space panel
  /** The panel opened. `front` is the app you were in, when the helper could tell. */
  onPanel(handler: (opened: { front: string | null; key: string | null }) => void): Stop
  /** The panel drew what it opened with: the end of "how long did it take". `room` is its page's height. */
  panelDrawn(room: number): void
  closePanel(): void
  /** How tall the card is, in the page's own pixels, which the app's zoom makes bigger than a window's. */
  sizePanel(height: number): void
  grab(what: DesktopGrabKind): Promise<DesktopGrab>
  /** What there is to picture, front first; `null` until macOS lets the app record the screen. An app from before these three has none. */
  views?(): Promise<DesktopView[] | null>
  pictureOf?(id: string): Promise<DesktopGrab>
  /** Opens Apple's photo picker over this window. `coming` says how many were picked, as they may have to come from iCloud. */
  photos?(coming: (count: number) => void): Promise<DesktopPhotos>
  /** Has macOS ask, or opens its settings when it already did. */
  allow(permission: DesktopPermission): Promise<boolean>
  /** Shows the main window at an address of the page's. */
  open(path: string): void
  onOpen(handler: (path: string) => void): Stop
  /** A `usualbot://` link opened on this Mac, as it was written (`model/links/appLink.ts`). An app from before these has none. */
  onLink?(handler: (link: string) => void): Stop

  /** Quick Message's key. An app from before it could be chosen has none. */
  readonly quickKey?: {
    read(): Promise<DesktopQuickKey | null>
    change(change: DesktopQuickKeyChange): Promise<DesktopQuickKey | null>
  }

  // Push to talk in other apps
  /** The key the app hears, and whether macOS lets it. */
  talkKey?(): Promise<{ key: DesktopTalkKey | null; status: DesktopTalkStatus }>
  chooseTalkKey(key: DesktopTalkKey | null): Promise<DesktopTalkStatus>
  onTalk(handler: (step: 'begin' | 'release' | 'cancel') => void): Stop
  /** The pill shows while there's something to say; the page isn't slowed down meanwhile. */
  setTalking(on: boolean): void

  // Settings › Privacy's lock. An app from before it has none.
  readonly lock?: {
    /** As the page started, so a locked window never draws a chat. */
    readonly atStart: DesktopLock | null
    onChange(handler: (lock: DesktopLock) => void): Stop
    change(change: DesktopLockChange): Promise<DesktopLock | null>
    unlock(): Promise<boolean>
  }

  /** Whether you're at this Mac, in any app. An app from before it has none. */
  readonly atMac?: {
    readonly atStart: boolean
    onChange(handler: (isAt: boolean) => void): Stop
  }

  // Around the app
  setGlance(glance: DesktopGlance): void
  /** Answered from the menu bar item. */
  onAnswer?(handler: (answer: DesktopWaitingAnswer) => void): Stop
  setRoster?(roster: DesktopRoster): void
  /** Only when a Bot or its look changed: they're large. */
  setPictures?(pictures: DesktopPictures): void
  onAsk?(handler: (ask: DesktopAsk) => void): Stop
  answerAsk?(id: string, answer: DesktopAnswer): void
  /** The page is ready for what was shared, now and later. */
  onIncoming(handler: (item: DesktopIncoming) => void): Stop
  extras(): Promise<DesktopExtras>
  setOpensAtLogin(on: boolean): Promise<DesktopExtras>
  /** System Settings › General › Login Items. */
  showLoginItems?(): void
  /** The parts Chromium is made of, and their licenses, in the browser. */
  showChromiumLicences?(): void
  update(): Promise<DesktopUpdate>
  installUpdate(): void
  onUpdate(handler: (update: DesktopUpdate) => void): Stop
  choices?(): Promise<DesktopChoices>
  choose?(change: Partial<DesktopChoices>): Promise<DesktopChoices>
  /** A call or dictation is on: an update waits for it to end before it restarts the app by itself. */
  setBusy?(busy: boolean): void
}
