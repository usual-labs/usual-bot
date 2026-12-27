import { app, autoUpdater } from 'electron'
import type { DesktopUpdate } from '../../Web/shared/desktopTrials.js'
import { safeWords, stopwatch, watch } from '../../Web/src/model/watch/watch.js'
import type { Bundled } from './bundled.js'
import type { PageIPC } from './fromPage.js'

/**
 * Updates with what Electron has on the Mac (Squirrel.Mac): a feed file and a zip on any web server
 * (scripts/make-update.mjs). It takes only an app signed by the same certificate as this one, so an
 * ad hoc build can't update. It looks a little after launch and then twice a day.
 */
const firstMs = 60_000
const everyMs = 12 * 60 * 60_000

export class Updates {
  state: DesktopUpdate
  private readonly took = { check: stopwatch(), download: stopwatch() }

  constructor(
    ipc: PageIPC,
    bundled: Bundled,
    private readonly tell: (update: DesktopUpdate) => void,
    /** The main window only hides when closed, which would stop Squirrel's restart. */
    private readonly quitting: () => void
  ) {
    this.state = !app.isPackaged ? { state: 'off', why: 'notPackaged' } : bundled.feed ? { state: 'idle' } : { state: 'off', why: 'noFeed' }
    ipc.handle<DesktopUpdate>('desktop:update', { state: 'idle' }, () => this.state)
    ipc.on('desktop:update-check', () => this.check())
    ipc.on('desktop:update-install', () => this.install())
    if (this.state.state === 'off' || !bundled.feed) return
    try {
      autoUpdater.setFeedURL({ url: bundled.feed, serverType: 'json' })
    } catch (error) {
      // What an ad hoc signature gets.
      this.set({ state: 'failed', words: safeWords(error) })
      return
    }
    autoUpdater.on('error', (error) => this.set({ state: 'failed', words: safeWords(error) }))
    autoUpdater.on('update-not-available', () => this.set({ state: 'none' }))
    autoUpdater.on('update-available', () => {
      this.took.download = stopwatch()
      this.set({ state: 'downloading' })
    })
    autoUpdater.on('update-downloaded', (_event, _notes, version) => {
      watch('update.downloaded', { ms: this.took.download() })
      this.set({ state: 'ready', version: version || 'a new version' })
    })
    autoUpdater.on('before-quit-for-update', () => watch('update.installing'))
    setTimeout(() => this.check(), firstMs)
    setInterval(() => this.check(), everyMs)
  }

  check() {
    // A second check while one runs downloads the same update twice.
    if (this.state.state === 'off' || this.state.state === 'checking' || this.state.state === 'downloading' || this.state.state === 'ready') return
    this.took.check = stopwatch()
    this.set({ state: 'checking' })
    autoUpdater.checkForUpdates()
  }

  install() {
    if (this.state.state !== 'ready') return
    this.quitting()
    autoUpdater.quitAndInstall()
  }

  private set(update: DesktopUpdate) {
    this.state = update
    watch(`update.${update.state}`, { ms: update.state === 'none' || update.state === 'failed' ? this.took.check() : null, words: update.state === 'failed' ? update.words : null })
    this.tell(update)
  }
}
