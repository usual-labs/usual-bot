import { BrowserWindow, nativeTheme, screen, shell } from 'electron'
import { defaultSize, minimumSize, restoredBounds } from './bounds.js'
import { addContextMenu } from './contextMenu.js'
import { destinationOf, navigationOf } from './policy.js'
import type { SettingsFile } from './settings.js'
import { lightsPosition, titleBarRoom } from './titleBar.js'
import { nearestStep, zoomedIn, zoomedOut } from './zoom.js'

/** The window's colour before the page draws: `--window` in Web/src/styles.css, so nothing flashes white. */
const background = { light: '#f5f5f5', dark: '#101010' }

/** The Mac app's chat windows open at 620 by 760 (Web/src/features/shell/chatLinks.ts). */
const chatSize = { width: 620, height: 760 }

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
 * the chats opened in windows of their own, which close for good.
 */
export class Windows {
  main: BrowserWindow | null = null
  quitting = false
  private readonly chats = new Set<BrowserWindow>()

  constructor(private readonly options: WindowsOptions) {}

  private make(bounds: Partial<Electron.Rectangle>, url: string): BrowserWindow {
    const window = new BrowserWindow({
      ...bounds,
      minWidth: minimumSize.width,
      minHeight: minimumSize.height,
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
        // Throttled while hidden, minimised or covered: the page reads as hidden and stops drawing.
        // Replies and alerts arrive on the socket, which throttling doesn't hold up.
        backgroundThrottling: !this.options.painting
      }
    })
    const contents = window.webContents
    const { origin } = this.options
    contents.setWindowOpenHandler(({ url: target }) => {
      const destination = destinationOf(target, origin)
      if (destination === 'appWindow') this.openChat(target, window)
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
    contents.on('did-finish-load', () => this.applyZoom(window))
    contents.on('preload-error', (_event, path, error) => console.error(`[usual-bot-desktop] The bridge (${path}) failed:`, error.message))
    addContextMenu(contents, origin)
    if (!this.options.hidden) window.once('ready-to-show', () => window.show())
    void window.loadURL(url)
    return window
  }

  createMain(): BrowserWindow {
    const saved = this.options.settings.get()
    const screens = screen.getAllDisplays().map((display) => display.workArea)
    const bounds = restoredBounds(saved.bounds, screens) ?? defaultSize
    const window = this.make(bounds, `${this.options.origin}/`)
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

  /** Open in New Window: the chat in a window of its own, on the same server. */
  openChat(url: string, from: BrowserWindow | null) {
    const [x, y] = from && !from.isDestroyed() ? from.getPosition() : [undefined, undefined]
    const window = this.make({ ...chatSize, ...(x !== undefined && y !== undefined ? { x: x + 60, y: y + 60 } : {}) }, url)
    this.chats.add(window)
    window.on('closed', () => this.chats.delete(window))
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
    return BrowserWindow.getFocusedWindow() ?? this.main
  }

  /** Every window's page again, as when the screens come from another server. */
  reload() {
    for (const window of [this.main, ...this.chats]) if (window && !window.isDestroyed()) window.webContents.reloadIgnoringCache()
  }

  sendCommand(command: string) {
    this.front()?.webContents.send('desktop:command', command)
  }

  get zoom(): number {
    return nearestStep(this.options.settings.get().zoom ?? 1)
  }

  setZoom(change: 'in' | 'out' | 'reset') {
    const zoom = change === 'in' ? zoomedIn(this.zoom) : change === 'out' ? zoomedOut(this.zoom) : 1
    this.options.settings.set({ zoom })
    for (const window of BrowserWindow.getAllWindows()) this.applyZoom(window)
  }

  /** The page's zoom, and the traffic lights moved to match it (titleBar.ts). */
  private applyZoom(window: BrowserWindow) {
    const { zoom } = this
    window.webContents.setZoomFactor(zoom)
    window.setWindowButtonPosition(lightsPosition(zoom))
    window.webContents.send('desktop:title-bar', titleBarRoom(zoom))
  }
}
