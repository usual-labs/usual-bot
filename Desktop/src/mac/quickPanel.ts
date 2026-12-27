import { app, type BrowserWindow } from 'electron'
import { stopwatch, watch } from '../../../Web/src/model/watch/watch.js'
import type { PageIPC } from '../fromPage.js'
import type { Windows } from '../windows.js'
import type { AppLock } from './appLock.js'
import type { Helper } from './helper.js'
import { makePanel, pointerArea } from './panel.js'

/** Wider than its card, for the card's shadow. */
const width = 720
const heights = { first: 180, most: 680 }

export interface Front {
  app: string | null
  pid: number
  window: number
}

/**
 * The ⌥Space panel (App/macOS/QuickPanel.swift), as an Electron window. It's made once, hidden,
 * soon after launch, so the key shows a page that's already there. What the Bots are and what they
 * say comes from the main window's page: the panel has no connection of its own.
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
    ipc.on('desktop:panel-drawn', () => {
      if (this.opened) watch('panel.drawn', { ms: this.opened() })
      this.opened = null
    })
    ipc.on('desktop:panel-size', (height) => {
      const window = this.window
      if (!window || window.isDestroyed() || typeof height !== 'number' || !Number.isFinite(height)) return
      const [x = 0, y = 0] = window.getPosition()
      window.setBounds({ x, y, width, height: Math.round(Math.min(heights.most, Math.max(80, height))) })
    })
  }

  /** Before it's asked for, so opening it is only showing it. */
  prepare(): BrowserWindow {
    if (this.window && !this.window.isDestroyed()) return this.window
    const window = makePanel(this.windows, this.options, 'quick', { width, height: heights.first }, true)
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
    const area = pointerArea()
    // Centred, a little above the middle, like Spotlight.
    window.setPosition(Math.round(area.x + (area.width - width) / 2), Math.round(area.y + area.height * 0.16))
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

  /** Out of the way while `work` runs, then back as it was, with the keyboard. */
  async aside<T>(work: () => Promise<T>): Promise<T> {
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
