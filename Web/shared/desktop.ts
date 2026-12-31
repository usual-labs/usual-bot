/**
 * The contract between the page and the Mac app (`Desktop/`), which runs our server inside itself and
 * shows the page in its own window. Its preload script hands the page `window.usualBotDesktop`; there's
 * none in the tests' browser, and nothing here is used there.
 */

import type { DesktopSpeech } from './desktopSpeech.js'
import type { DesktopMac } from './desktopMac.js'

/** The cookie the app's window sends with every request; the server refuses anything without it. */
export const desktopCookie = 'usualbot_desktop'

/** The server's messages with the app over Electron's `parentPort` (`server/desktop.ts`). */
export type DesktopServerMessage =
  /** Server to app: listening on this loopback port. */
  | { type: 'listening'; port: number }
  /** Server to app: encrypt or decrypt the state file's text with the Keychain (`safeStorage`). */
  | { type: 'seal' | 'open'; id: number; text: string }
  /** App to server: the launch's secret, before any request can arrive. */
  | { type: 'secret'; secret: string }
  /** App to server: the answer to `seal` or `open`; a failure says whether the Keychain gave no key. */
  | { type: 'sealed' | 'opened'; id: number; text?: string; error?: string; reason?: 'denied' | 'unreadable' }

/** What the page shows as a notification of its own (`NotificationShelf.show`). */
export interface DesktopNotification {
  title: string
  subtitle?: string
  body: string
  /** A PNG data URL: who spoke. */
  icon?: string
  actions?: Array<{ action: string; title: string }>
  /** A field to type in, with this in it while it's empty. */
  reply?: string
  tag: string
  silent: boolean
  /** `NotificationData`: the chat it opens, and what takes it down once read. */
  data: Record<string, unknown>
}

/** What was pressed or typed on a notification, with its `data`. */
export interface DesktopNotificationAnswer {
  data: Record<string, unknown>
  action?: string
  text?: string
}

export interface ShownDesktopNotification {
  tag: string
  data: Record<string, unknown>
}

/**
 * What the menu bar asks the page to do: a shortcut ID from `keyboard.ts`, `goToChat:3` for the
 * third chat, `notifications:<id>` for a choice of the open chat's, or `zoom:in`, `zoom:out` and
 * `zoom:reset` while a picture or table has the zoom.
 */
export type DesktopCommand = string

/** One line of a menu the page fills. Without a label it's a separator, without an ID words that do nothing. */
export interface DesktopMenuChoice {
  id?: string
  label?: string
  ticked?: boolean
  off?: boolean
  entries?: DesktopMenuChoice[]
}

/** What the menu bar's items can do in the page now (`features/shell/menuBar.ts`). */
export interface DesktopMenuState {
  /** The commands that would do something; the others are off. */
  on: string[]
  ticked: string[]
  /** Words that differ from the menu's own: "Hide Terminal", "Expand Sidebar". */
  labels: Record<string, string>
  /** The chats ⌘1 to ⌘9 open, by name. */
  chats: string[]
  /** View › Notifications, for the chat that's open. */
  notifications: DesktopMenuChoice[]
  /** View's zoom is the window's; `false` while a picture or table is open and takes it. */
  zoomsPage: boolean
}

/** How long the Mac app keeps what Settings › General › Diagnostics saves. */
export const diagnosticsKept = { days: 7, bytes: 200_000_000, crashDays: 30, crashes: 5 } as const

export interface DesktopCrash {
  id: string
  at: number
  /** The whole app, or one window's page, which opens again by itself. */
  what: 'app' | 'page'
}

export interface DesktopDiagnostics {
  records: boolean
  bytes: number
  /** When the oldest file kept was started. */
  oldest: number | null
  keepsCrashes: boolean
  /** Newest first. */
  crashes: DesktopCrash[]
  /** The newest crash the sidebar hasn't offered yet. */
  offer: DesktopCrash | null
}

/** The app and the Mac it runs on, for a problem report: kinds, never this one's name. */
export interface DesktopAbout {
  version: string
  electron: string
  /** "macOS 27.3". */
  system: string
  /** "Mac15,6". */
  device: string
}

/** A Hermes answering on this Mac at 127.0.0.1, and what it said about itself without a sign-in. */
export interface HermesHere {
  /** `http://127.0.0.1:9120`. */
  address: string
  version: string
  /** Off, it serves only its own page on its own machine. */
  signInRequired: boolean
  /** It offers the sign-in for apps that Usual Bot uses. */
  canSignIn: boolean
}

/** What the traffic lights cover of the page's top left, in the page's pixels at its zoom. */
export interface DesktopTitleBar {
  /** Keep the sidebar's buttons right of this. */
  left: number
  /** Keep content that starts at the very top (the phone's layout) below this. */
  top: number
}

/** Part of the window to picture, in the page's pixels, and how many pixels wide to make it. */
export interface DesktopSnapshotPart {
  x: number
  y: number
  width: number
  height: number
  wide: number
}

/** `window.usualBotDesktop`, from Desktop/src/preload.ts. */
export interface DesktopBridge {
  readonly version: 1
  /** A menu item was picked. Returns a function that stops listening. */
  onCommand(handler: (command: DesktopCommand) => void): () => void
  /** What the menu bar's items can do now. An app from before this has none, and its items stay on. */
  setMenu?(state: DesktopMenuState): void
  /** The Dock icon's count; 0 takes it away. */
  setBadge(count: number): void
  /** Settings › Appearance, so the window's own parts (title bar, menus) match. */
  setAppearance(choice: 'system' | 'light' | 'dark'): void
  notify(notification: DesktopNotification): void
  shownNotifications(): Promise<ShownDesktopNotification[]>
  closeNotification(tag: string): void
  /** A notification was clicked: its `data`. */
  onNotificationClick(handler: (data: Record<string, unknown>) => void): () => void
  /** A notification was answered where it is, without the window. */
  onNotificationAnswer?(handler: (answer: DesktopNotificationAnswer) => void): () => void
  /** The traffic lights' room, after each load and zoom change. */
  onTitleBar(handler: (room: DesktopTitleBar) => void): () => void
  /** View's zoom, for Settings. An app from before it was in Settings has none. */
  readonly zoom?: {
    /** The steps it can be at, 1 for 100%. */
    readonly steps: readonly number[]
    read(): Promise<number>
    choose(step: number): void
    onChange(handler: (step: number) => void): () => void
  }
  /** Whether the app is waiting on the Keychain (macOS may be asking for the Mac's password). */
  keychainWaiting(): Promise<boolean>
  onKeychainWaiting(handler: (waiting: boolean) => void): () => void
  /** Quits and opens the app again: the Keychain is asked again only in a new launch. */
  relaunch(): void
  /** The official Hermes app on this Mac, whose own settings have what Usual Bot has no screen for. */
  readonly hermesApp?: {
    isInstalled(): Promise<boolean>
    openSettings(): void
  }
  /** The Hermes running on this Mac; `null` when none answers. An app from before it has none. */
  hermesHere?(): Promise<HermesHere | null>
  /** This Mac's name, which the app before 0.24.0 gave gateways (`forgetOldMac`). */
  macName?(): Promise<string | null>
  /** Dictation and calls "On this Mac" (`desktopSpeech.ts`). Not in an app run from a checkout. */
  readonly speech?: DesktopSpeech
  /** Hands a file on the page to the Mac. An app from before this has none. */
  readonly files?: {
    /** The Mac's Share menu, at the pointer. */
    share(name: string, data: Uint8Array): void
    openInPreview(name: string, data: Uint8Array): void
    /** In the app the Mac opens it with. An app from before the three below has none of them. */
    open?(name: string, data: Uint8Array): void
    quickLook?(name: string, data: Uint8Array): void
    /** The Mac's Share menu for a web address. */
    shareLink?(address: string): void
    /** Several at once, as a report with its screenshot. */
    shareAll?(files: Array<{ name: string; data: Uint8Array }>): void
  }
  /** Settings › General › Diagnostics. An app from before it has none. */
  readonly diagnostics?: {
    read(): Promise<DesktopDiagnostics>
    change(change: { records?: boolean; keepsCrashes?: boolean }): Promise<DesktopDiagnostics>
    /** Makes a zip and shows it in the Finder. `false` when it couldn't. */
    export(): Promise<boolean>
    deleteAll(): Promise<DesktopDiagnostics>
    /** The Mac's Share menu for a crash's report, at the pointer. */
    shareCrash(id: string): void
    /** The sidebar's offer was answered: it isn't made again. */
    offered(): void
    onChange(handler: (state: DesktopDiagnostics) => void): () => void
  }
  /** This window as a PNG, for a problem report, or part of it, for an artifact's tile. `null` while there's nothing to picture. */
  snapshot?(part?: DesktopSnapshotPart): Promise<Uint8Array | null>
  about?(): Promise<DesktopAbout>
  /** What the Mac adds around the chats (`desktopMac.ts`). */
  readonly mac?: DesktopMac
}
