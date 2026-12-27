import { BrowserWindow, nativeTheme, screen, shell, systemPreferences } from 'electron'
import { defaultSize, minimumSize, restoredBounds } from './bounds.js'
import { type OwnWindow, ownWindowOf, ownWindowSizes, placedBeside, savedChats } from './chatWindows.js'
import { addContextMenu } from './contextMenu.js'
import { destinationOf, navigationOf } from './policy.js'
import type { SettingsFile } from './settings.js'
import { lightsPosition, titleBarRoom } from './titleBar.js'
import { watch } from '../../Web/src/model/watch/watch.js'
import type { DesktopWindowKind } from '../../Web/shared/desktopTrials.js'
import { comesBack } from './watch/crashReports.js'
import { watchWindow } from './watch/watchApp.js'
import { nearestStep, zoomedIn, zoomedOut } from './zoom.js'

/** The window's colour before the page draws: `--window` in Web/src/styles.css, so nothing flashes white. */
const background = { light: '#f5f5f5', dark: '#101010' }

const trialsSize = { width: 640, height: 780 }

export interface WindowsOptions {
  origin: string
  preload: string
  settings: SettingsFile
  /** The smoke test: never shown, never in front. */
  hidden: boolean
  /** The smoke test's other run: never shown, but drawing as a window behind others does. */
  painting: boolean
}

/**
 * The main window, which closing only hides (the app keeps running, and alerts keep coming), and
 * what opens in windows of its own, which close for good: a chat, a Bot's computer and its browser.
 */
export class Windows {
  main: BrowserWindow | null = null
  quitting = false
  /** Those with one chat, computer or browser each, and which. */
  private readonly chats = new Map<BrowserWindow, OwnWindow>()
  private trials: BrowserWindow | null = null
  /** The ⌥Space panel and push to talk's pill, made elsewhere (mac/panel.ts). */
  private readonly panels = new Map<number, DesktopWindowKind>()

  constructor(private readonly options: WindowsOptions) {}

  private make(bounds: Partial<Electron.Rectangle>, url: string, kind: DesktopWindowKind): BrowserWindow {
    const minimum = kind in ownWindowSizes ? ownWindowSizes[kind as OwnWindow['kind']].minimum : minimumSize
    const window = new BrowserWindow({
      ...bounds,
      minWidth: minimum.width,
      minHeight: minimum.height,
      show: false,
      // The smoke test's window is never shown: then the page must also know it's hidden, as after ⌘W.
      paintWhenInitiallyHidden: !this.options.hidden || this.options.painting,
      // The page makes room for the traffic lights in its sidebar (`.desktop-app` in Web/src/styles.css).
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: lightsPosition(this.zoom),
      backgroundColor: nativeTheme.shouldUseDarkColors ? background.dark : background.light,
      webPreferences: {
        preload: this.options.preload,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: true,
        // Chromium's PDF viewer counts as one, and it's the only one left: a PDF beside the chat needs it.
        plugins: true,
        additionalArguments: [`--usual-window=${kind}`],
        // Throttled while hidden, minimised or covered: the page reads as hidden and stops drawing.
        // Replies and alerts arrive on the socket, which throttling doesn't hold up.
        backgroundThrottling: !this.options.painting
      }
    })
    watchWindow(window, kind)
    this.guard(window)
    const contents = window.webContents
    contents.on('did-finish-load', () => this.applyZoom(window))
    addContextMenu(contents, this.options.origin)
    if (!this.options.hidden) window.once('ready-to-show', () => window.show())
    void window.loadURL(url)
    return window
  }

  /** Where a window of the app's may go (policy.ts): nowhere but the app's own page, which opens again if it crashes. */
  guard(window: BrowserWindow) {
    const contents = window.webContents
    const { origin } = this.options
    contents.setWindowOpenHandler(({ url: target }) => {
      const destination = destinationOf(target, origin)
      if (destination === 'appWindow') this.openOwn(target, window)
      else if (destination === 'external') void shell.openExternal(target)
      return { action: 'deny' }
    })
    const guard = (event: Electron.Event, target: string) => {
      const where = navigationOf(target, origin)
      if (where === 'stay') return
      event.preventDefault()
      if (where === 'external') void shell.openExternal(target)
    }
    contents.on('will-navigate', (event) => guard(event, event.url))
    contents.on('will-redirect', (event) => guard(event, event.url))
    const crashes: number[] = []
    contents.on('render-process-gone', (_event, { reason }) => {
      if (reason === 'clean-exit' || this.quitting) return
      crashes.push(Date.now())
      if (comesBack(crashes, Date.now())) setTimeout(() => !window.isDestroyed() && contents.reload(), 500)
    })
    contents.on('preload-error', (_event, path, error) => console.error(`[usual-bot-desktop] The bridge (${path}) failed:`, error.message))
  }

  /** Says which window a page is in, for the log. */
  kindOf(contents: Electron.WebContents): DesktopWindowKind | null {
    if (contents === this.main?.webContents) return 'main'
    if (contents === this.trials?.webContents) return 'trials'
    return this.panels.get(contents.id) ?? [...this.chats].find(([window]) => !window.isDestroyed() && window.webContents === contents)?.[1].kind ?? null
  }

  addPanel(window: BrowserWindow, kind: DesktopWindowKind) {
    const { id } = window.webContents
    this.panels.set(id, kind)
    window.on('closed', () => this.panels.delete(id))
  }

  get mainContents(): Electron.WebContents | null {
    return this.main && !this.main.isDestroyed() ? this.main.webContents : null
  }

  createMain(): BrowserWindow {
    const saved = this.options.settings.get()
    const screens = screen.getAllDisplays().map((display) => display.workArea)
    const bounds = restoredBounds(saved.bounds, screens) ?? defaultSize
    const window = this.make(bounds, `${this.options.origin}/`, 'main')
    if (saved.maximized && !this.options.hidden) window.once('ready-to-show', () => window.maximize())
    const remember = () => {
      if (window.isDestroyed() || window.isMinimized() || window.isFullScreen()) return
      this.options.settings.set(window.isMaximized() ? { maximized: true } : { bounds: window.getNormalBounds(), maximized: false })
    }
    window.on('resize', remember)
    window.on('move', remember)
    window.on('close', (event) => {
      remember()
      if (this.quitting) return
      // As Mac apps do: the Dock icon brings it back.
      event.preventDefault()
      if (window.isFullScreen()) {
        window.once('leave-full-screen', () => window.hide())
        window.setFullScreen(false)
      } else window.hide()
    })
    window.on('closed', () => {
      if (this.main === window) this.main = null
    })
    this.main = window
    return window
  }

  /** Open in New Window, and a Bot's Computer and Browser: a window of its own, on the same server. What has one comes forward in it. */
  openOwn(url: string, from: BrowserWindow | null) {
    const wanted = ownWindowOf(url)
    if (wanted === null) return
    const shown = [...this.chats].find(([window, { path }]) => !window.isDestroyed() && path === wanted.path)
    if (shown) return void this.reveal(shown[0])
    const { opens } = ownWindowSizes[wanted.kind]
    if (!from || from.isDestroyed()) return this.makeOwn(wanted, opens)
    const beside = from.getBounds()
    this.makeOwn(wanted, placedBeside(beside, opens, screen.getDisplayMatching(beside).workArea))
  }

  private makeOwn(own: OwnWindow, place: Partial<Electron.Rectangle>) {
    const window = this.make(place, `${this.options.origin}${own.path}`, own.kind)
    this.chats.set(window, own)
    const remember = () => this.rememberChats()
    window.on('resize', remember)
    window.on('move', remember)
    // A Bot renamed moves its chat's address.
    window.webContents.on('did-navigate-in-page', (_event, address, isMainFrame) => {
      const now = isMainFrame ? ownWindowOf(address) : null
      if (now?.kind !== own.kind || now.path === this.chats.get(window)?.path) return
      this.chats.set(window, now)
      remember()
    })
    window.on('closed', () => {
      this.chats.delete(window)
      remember()
    })
    remember()
  }

  /** Quitting closes them all, and they come back as they were. */
  private rememberChats() {
    if (this.quitting) return
    const chats = [...this.chats].flatMap(([window, { path }]) => (window.isDestroyed() ? [] : [{ path, bounds: window.getNormalBounds() }]))
    this.options.settings.set({ chats })
  }

  /** What was in windows of its own at the last Quit, unless macOS closes windows when an app quits (System Settings › Desktop & Dock). */
  reopenChats() {
    const { settings, hidden } = this.options
    if (hidden || !systemPreferences.getUserDefault('NSQuitAlwaysKeepsWindows', 'boolean')) return
    const screens = screen.getAllDisplays().map((display) => display.workArea)
    for (const { kind, path, bounds } of savedChats(settings.get().chats, screens)) this.makeOwn({ kind, path }, bounds ?? ownWindowSizes[kind].opens)
  }

  /** View ▸ Trials: what to try, and what was measured (Web/src/features/trials). */
  openTrials() {
    if (this.trials && !this.trials.isDestroyed()) return void this.reveal(this.trials)
    const window = this.make(trialsSize, `${this.options.origin}/?window=trials`, 'trials')
    this.trials = window
    window.on('closed', () => (this.trials = null))
  }

  /** The window in front, or the main one, shown; never in the smoke test. */
  reveal(window: BrowserWindow | null = null): BrowserWindow | null {
    const target = window ?? this.main ?? this.createMain()
    if (!this.options.hidden) {
      if (target.isMinimized()) target.restore()
      target.show()
      target.focus()
    }
    return target
  }

  /** Where a menu item acts: the window in front, else the main one. */
  front(): BrowserWindow | null {
    const focused = BrowserWindow.getFocusedWindow()
    // The Trials window has no chats, and the panel isn't a place for a menu's command.
    return focused && focused !== this.trials && !this.panels.has(focused.webContents.id) ? focused : this.main
  }

  /** Every window's page again, as when the screens come from another server. */
  reload() {
    for (const window of [this.main, this.trials, ...this.chats.keys()]) if (window && !window.isDestroyed()) window.webContents.reloadIgnoringCache()
  }

  sendCommand(command: string) {
    this.front()?.webContents.send('desktop:command', command)
  }

  get zoom(): number {
    return nearestStep(this.options.settings.get().zoom ?? 1)
  }

  setZoom(change: 'in' | 'out' | 'reset' | number) {
    const zoom = change === 'in' ? zoomedIn(this.zoom) : change === 'out' ? zoomedOut(this.zoom) : change === 'reset' ? 1 : nearestStep(change)
    this.options.settings.set({ zoom })
    watch('zoom.chosen', { zoom })
    for (const window of [this.main, this.trials, ...this.chats.keys()]) if (window && !window.isDestroyed()) this.applyZoom(window)
  }

  /** The page's zoom, and the traffic lights moved to match it (titleBar.ts). */
  private applyZoom(window: BrowserWindow) {
    const { zoom } = this
    window.webContents.setZoomFactor(zoom)
    window.setWindowButtonPosition(lightsPosition(zoom))
    window.webContents.send('desktop:title-bar', titleBarRoom(zoom))
    window.webContents.send('desktop:zoomed', zoom)
  }
}
