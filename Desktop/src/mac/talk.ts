import type { BrowserWindow } from 'electron'
import type { DesktopTalkKey, DesktopTalkStatus } from '../../../Web/shared/desktopTrials.js'
import { stopwatch, watch } from '../../../Web/src/model/watch/watch.js'
import type { PageIPC } from '../fromPage.js'
import type { SettingsFile } from '../settings.js'
import type { Windows } from '../windows.js'
import type { Helper } from './helper.js'
import type { HelperReply } from './helperLines.js'
import { HoldTimer, isTalkKey } from './holdTimer.js'
import { makePanel, pointerArea } from './panel.js'

/** Room for the pill with two lines of words and its shadow; the page puts it 60 px down. */
const pill = { width: 480, height: 220 }

/**
 * Push to talk from any app: the helper hears the key, the main window's page listens and sends
 * (Web/src/features/trials/TalkHost.tsx), and a pill floats at the bottom of the screen meanwhile.
 */
export class Talk {
  status: DesktopTalkStatus = 'off'
  private window: BrowserWindow | null = null
  private held: (() => number) | null = null
  private readonly timer = new HoldTimer((step) => {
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
    private readonly changed: () => void
  ) {
    ipc.handle<DesktopTalkStatus>('desktop:talk-key', 'off', async (key) => {
      this.settings.set({ talkKey: isTalkKey(key) ? key : null })
      await this.watchKey()
      return this.status
    })
    ipc.on('desktop:talking', (on) => this.show(on === true))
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
    this.window = makePanel(this.windows, this.options, 'talk', pill, false)
    return this.window
  }

  private show(on: boolean) {
    if (!on) {
      this.window?.hide()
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
