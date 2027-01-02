import { app, type BrowserWindow, screen } from 'electron'
import { stopwatch, watch } from '../../../Web/src/model/watch/watch.js'
import type { PageIPC } from '../fromPage.js'
import type { Windows } from '../windows.js'
import type { AppLock } from './appLock.js'
import type { Helper } from './helper.js'
import { makePanel, pointerArea } from './panel.js'
import { panelBounds, panelSize } from './panelBounds.js'

export interface Front {
  app: string | null
  pid: number
  window: number
}

/**
 * The ⌥Space panel, as an Electron window. It's made once, hidden, soon after launch, so the key shows a
 * page that's already there. What the Bots are and what they say comes from the main window's page: the
 * panel has no connection of its own.
 */
export class QuickPanel {
  /** What was in front when it opened; the grabs read from it. */
  front: Front | null = null
  /** Over zero while macOS asks for something: losing the keyboard then isn't a click elsewhere. */
  holds = 0
  private window: BrowserWindow | null = null
  /** Out of sight while you pick an area; its key does nothing then. */
  private isAside = false
  private opened: (() => number) | null = null
  /** How tall the page says its card is, in the page's own pixels. */
  private card = 180

  constructor(
    private readonly windows: Windows,
    private readonly options: { origin: string; preload: string },
    private readonly helper: Helper,
    ipc: PageIPC,
    private readonly lock: () => AppLock,
    /** Its key, as the page's Esc line names it. */
    private readonly key: () => string | null
  ) {
    ipc.on('desktop:panel-close', () => this.close('page'))
    ipc.on('desktop:panel-drawn', (room) => {
      // `room` is what the page has to draw in: less than `card`, and its end is cut off.
      if (this.opened) watch('panel.drawn', { ms: this.opened(), card: this.card, room: typeof room === 'number' ? room : null, zoom: this.windows.zoom })
      this.opened = null
    })
    ipc.on('desktop:panel-size', (height) => {
      if (typeof height !== 'number' || !Number.isFinite(height)) return
      this.card = height
      this.fit()
    })
  }

  /** As tall as its card, from the corner it's at. */
  private fit() {
    const { window } = this
    if (!window || window.isDestroyed()) return
    const now = window.getBounds()
    const { y, height } = screen.getDisplayMatching(now).workArea
    const size = panelSize(this.card, this.windows.zoom, Math.max(1, y + height - now.y))
    window.setBounds({ x: now.x, y: now.y, ...size })
    const got = window.getBounds()
    if (got.height !== size.height || got.width !== size.width) watch('problem.panel_size', { asked: size.height, got: got.height, shown: window.isVisible() })
  }

  /** Before it's asked for, so opening it is only showing it. */
  prepare(): BrowserWindow {
    if (this.window && !this.window.isDestroyed()) return this.window
    const window = makePanel(this.windows, this.options, 'quick', panelSize(this.card, this.windows.zoom, Infinity), true)
    window.on('blur', () => {
      if (this.holds === 0) this.close('blur')
    })
    window.on('closed', () => (this.window = null))
    this.window = window
    return window
  }

  get isOpen() {
    return this.window !== null && !this.window.isDestroyed() && this.window.isVisible()
  }

  toggle() {
    if (this.isAside) return
    if (this.isOpen) this.close('key')
    else this.show()
  }

  /** Locked, macOS asks first and the panel opens after: it shows what waits and what a Bot says. */
  show() {
    const lock = this.lock()
    lock.refresh()
    if (!lock.isLocked) return this.reveal()
    void lock.unlock().then((isOpen) => {
      if (isOpen && !this.isOpen) this.reveal()
    })
  }

  private reveal() {
    const ms = stopwatch()
    this.opened = ms
    const window = this.prepare()
    // The answer comes after the panel shows; the app's own windows don't count as in front.
    this.front = null
    void this.helper.ask('front').then((reply) => {
      if (reply?.ok && reply.pid !== undefined && reply.window !== undefined) this.front = { app: reply.app ?? null, pid: reply.pid, window: reply.window }
      this.tell()
    })
    // The zoom may have changed since its card was measured.
    window.setBounds(panelBounds(this.card, this.windows.zoom, pointerArea()))
    window.show()
    watch('panel.shown', { ms: ms() })
    this.tell()
  }

  private tell() {
    if (this.isOpen) this.window?.webContents.send('desktop:panel', { front: this.front?.app ?? null, key: this.key() })
  }

  close(why: 'page' | 'blur' | 'key' | 'open') {
    if (!this.isOpen) return
    this.window?.hide()
    watch('panel.closed', { why })
    // You were using the app: time away starts now.
    if (!app.isActive()) this.lock().restartAway()
  }

  /** Out of the way while `work` runs, then back as it was, with the keyboard. Closed, it stays so. */
  async aside<T>(work: () => Promise<T>): Promise<T> {
    if (!this.isOpen) return work()
    this.isAside = true
    this.window?.hide()
    try {
      return await work()
    } finally {
      this.isAside = false
      if (this.window && !this.window.isDestroyed()) this.window.show()
    }
  }

  /** Keeps it open while `work` has macOS ask something, then takes the keyboard again. */
  async holding<T>(work: () => Promise<T>): Promise<T> {
    this.holds++
    try {
      return await work()
    } finally {
      this.holds--
      if (this.holds === 0 && this.isOpen) this.window?.focus()
    }
  }
}
