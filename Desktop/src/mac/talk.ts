import { app, BrowserWindow } from 'electron'
import type { DesktopTalkKey, DesktopTalkStatus } from '../../../Web/shared/desktopTrials.js'
import { stopwatch, watch } from '../../../Web/src/model/watch/watch.js'
import type { PageIPC } from '../fromPage.js'
import type { SettingsFile } from '../settings.js'
import type { Windows } from '../windows.js'
import type { AppLock } from './appLock.js'
import type { Helper } from './helper.js'
import type { HelperReply } from './helperLines.js'
import { HoldTimer, isTalkKey } from './holdTimer.js'
import { makePanel, pointerArea } from './panel.js'

/** Room for the pill with four lines of words and its shadow; the page puts it 84 px up (PushToTalkPill.tsx). */
const pill = { width: 480, height: 272 }

/**
 * Push to talk from any app: the helper hears the key, the main window's page listens and sends
 * (Web/src/features/trials/TalkHost.tsx), and a pill floats at the bottom of the screen meanwhile.
 */
export class Talk {
  status: DesktopTalkStatus = 'off'
  private window: BrowserWindow | null = null
  private held: (() => number) | null = null
  /** Pressed while the app was locked: macOS asks to unlock instead, and nothing is said or sent. */
  private isRefused = false
  private readonly timer = new HoldTimer((step) => {
    if (step === 'begin') {
      const lock = this.lock()
      lock.refresh()
      this.isRefused = lock.isLocked || this.pageHears
      if (lock.isLocked) {
        watch('talk.locked')
        void lock.unlock()
      }
    }
    if (this.isRefused) return
    if (step === 'begin') this.slowPage(false)
    watch(`talk.${step}`, { held_ms: this.held?.() })
    this.windows.mainContents?.send('desktop:talk', step)
  })

  constructor(
    ipc: PageIPC,
    private readonly windows: Windows,
    private readonly options: { origin: string; preload: string },
    private readonly helper: Helper,
    private readonly settings: SettingsFile,
    private readonly lock: () => AppLock,
    /** Has macOS ask for Input Monitoring, the first time a key is chosen. */
    private readonly ask: () => Promise<void>,
    private readonly changed: () => void
  ) {
    ipc.handle<{ key: DesktopTalkKey | null; status: DesktopTalkStatus }>('desktop:talk-state', { key: null, status: 'off' }, async () => {
      // Allowed in System Settings meanwhile, it can start now.
      if (this.key && this.status !== 'watching') await this.watchKey()
      return { key: this.key, status: this.status }
    })
    ipc.handle<DesktopTalkStatus>('desktop:talk-key', 'off', async (key) => {
      this.settings.set({ talkKey: isTalkKey(key) ? key : null })
      await this.watchKey()
      if (this.status === 'needsPermission') await this.ask()
      return this.status
    })
    ipc.on('desktop:talking', (on) => this.show(on === true))
  }

  /** A window of the app's in front hears the key itself (PushToTalkPill.tsx), all but Fn. */
  private get pageHears(): boolean {
    const front = BrowserWindow.getFocusedWindow()
    const kind = front && this.windows.kindOf(front.webContents)
    return this.key !== 'fn' && (kind === 'main' || kind === 'chat')
  }

  get key(): DesktopTalkKey | null {
    const { talkKey } = this.settings.get()
    return isTalkKey(talkKey) ? talkKey : null
  }

  /** Tells the helper which key to hear: at launch, when it's chosen, and once Input Monitoring is on. */
  async watchKey() {
    const { key } = this
    if (!key) {
      if (this.status !== 'off') await this.helper.ask('stopKey')
      this.status = 'off'
    } else {
      const reply = await this.helper.ask('watchKey', { key })
      this.status = reply?.ok ? 'watching' : reply?.why === 'permission' || reply?.why === 'refused' ? 'needsPermission' : 'noHelper'
      if (this.status === 'watching') this.prepare()
    }
    watch('talk.key', { key: key ?? 'none', status: this.status })
    this.changed()
  }

  /** Allowed in System Settings meanwhile: checked when the app comes forward again. */
  checkAgain() {
    if (this.key && this.status === 'needsPermission') void this.watchKey()
  }

  heard(reply: HelperReply) {
    const { key } = this
    if (!key) return
    if (reply.step === 'down') {
      this.held = stopwatch()
      if (reply.secure) watch('talk.secure_input')
      this.timer.down(key, reply.secure === true)
    } else if (reply.step === 'up') this.timer.up()
    else this.timer.other()
  }

  private prepare(): BrowserWindow {
    if (this.window && !this.window.isDestroyed()) return this.window
    const window = makePanel(this.windows, this.options, 'talk', pill, false)
    // The pill keeps its size at every zoom, as the Mac app's does. Pages of one address share their
    // zoom unless told otherwise.
    window.webContents.on('did-finish-load', () => {
      window.webContents.setZoomMode('isolated')
      window.webContents.setZoomFactor(1)
    })
    this.window = window
    return window
  }

  private show(on: boolean) {
    if (!on) {
      this.window?.hide()
      if (!app.isActive()) this.lock().restartAway()
      return this.slowPage(true)
    }
    const window = this.prepare()
    if (window.isVisible()) return
    const area = pointerArea()
    window.setPosition(Math.round(area.x + (area.width - pill.width) / 2), area.y + area.height - pill.height)
    window.showInactive()
    watch('talk.pill', { ms: this.held?.() })
  }

  /** The main window's page does the listening, and hidden its timers would come once a second. */
  private slowPage(slow: boolean) {
    this.windows.mainContents?.setBackgroundThrottling(slow)
  }
}
