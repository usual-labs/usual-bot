import { type BrowserWindow, globalShortcut } from 'electron'
import { stopwatch, watch } from '../../../Web/src/model/watch/watch.js'
import type { PageIPC } from '../fromPage.js'
import type { Windows } from '../windows.js'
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
  /** The key macOS gave us, as menus show it. */
  key: string | null = null
  /** What was in front when it opened; the grabs read from it. */
  front: Front | null = null
  /** Over zero while macOS asks for something: losing the keyboard then isn't a click elsewhere. */
  holds = 0
  private window: BrowserWindow | null = null
  private taking = false
  private opened: (() => number) | null = null

  constructor(
    private readonly windows: Windows,
    private readonly options: { origin: string; preload: string },
    private readonly helper: Helper,
    ipc: PageIPC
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

  /**
   * ⌥Space, or ⌃⌥Space while macOS or another app (the Mac app itself) has it. Asked again when the
   * app comes forward, as the other may have quit since. Ours is given up first, or it would count.
   */
  async takeKey() {
    if (this.taking) return
    this.taking = true
    const choices = [
      { accelerator: 'Alt+Space', label: '⌥Space' },
      { accelerator: 'Control+Alt+Space', label: '⌃⌥Space' }
    ]
    try {
      for (const { accelerator } of choices) globalShortcut.unregister(accelerator)
      const taken = (await this.helper.ask('optionSpace'))?.optionSpaceTaken ?? false
      const before = this.key
      this.key = choices.slice(taken ? 1 : 0).find(({ accelerator }) => globalShortcut.register(accelerator, () => this.toggle()))?.label ?? null
      if (this.key !== before) watch('panel.key', { key: this.key ?? 'none', option_space_taken: taken })
    } finally {
      this.taking = false
    }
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
    if (this.isOpen) this.close('key')
    else this.show()
  }

  show() {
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
    if (this.isOpen) this.window?.webContents.send('desktop:panel', { front: this.front?.app ?? null, key: this.key })
  }

  close(why: 'page' | 'blur' | 'key' | 'open') {
    if (!this.isOpen) return
    this.window?.hide()
    watch('panel.closed', { why })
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
