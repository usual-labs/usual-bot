import { app, autoUpdater, BrowserWindow, dialog, net } from 'electron'
import type { DesktopUpdate } from '../../Web/shared/desktopMac.js'
import type { Bundled } from './bundled.js'
import type { PageIPC } from './fromPage.js'
import type { SettingsFile } from './settings.js'
import { Updates } from './updates.js'

/** The app's side of its updates: the windows that show one, the menu's Check for Updates, and an app that can't start. */
export class UpdateDesk {
  private readonly updates: Updates
  private heard: ((update: DesktopUpdate) => void) | null = null

  constructor(bundled: Bundled, settings: SettingsFile, quitting: () => void) {
    this.updates = new Updates({
      version: app.getVersion(),
      feed: !app.isPackaged ? { off: 'notPackaged' } : (bundled.feed ?? { off: 'noFeed' }),
      installer: autoUpdater,
      settings,
      quitting,
      // Chromium's, which goes through the Mac's proxy as the updater does.
      ask: ((address: URL, options: RequestInit) => net.fetch(address.href, options)) as typeof fetch,
      tell: (update) => {
        this.heard?.(update)
        this.show(update)
      }
    })
    this.updates.start()
  }

  serve(ipc: PageIPC) {
    ipc.handle<DesktopUpdate>('desktop:update', { state: 'idle' }, () => this.updates.state)
    ipc.on('desktop:update-install', () => this.updates.install())
  }

  /** Check for Updates in the menu: it always says what it found. */
  async check(reveal: () => void) {
    let update = await this.firstNews()
    if (update.state === 'downloading') {
      reveal()
      this.show({ ...update, isAsked: true })
      update = await this.updates.look()
      // The window heard already.
      if (update.state === 'ready') return
    }
    // The window has a card for it, or a question.
    if (update.state === 'ready') {
      reveal()
      return this.show(update)
    }
    const [message, detail] = found(update)
    await dialog.showMessageBox({ message, detail })
  }

  /** The app can't start, so there's no window to show a card in: a newer version, or the one before, may well start. */
  async cannotStart(why: string) {
    const offersUpdate = this.updates.state.state !== 'off'
    const { response } = await dialog.showMessageBox({
      type: 'error',
      message: 'Usual Bot can’t start',
      detail: why,
      buttons: offersUpdate ? ['Look for an Update', 'Quit'] : ['Quit'],
      cancelId: offersUpdate ? 1 : 0
    })
    if (offersUpdate && response === 0) {
      const update = await this.updates.look()
      if (update.state === 'ready') return this.updates.install()
      const [message, detail] = found(update)
      await dialog.showMessageBox({ message, detail })
    }
    app.exit(1)
  }

  /** What there is to say: that it's downloading comes before the download is done. */
  private firstNews(): Promise<DesktopUpdate> {
    const { state } = this.updates
    if (state.state === 'downloading') return Promise.resolve(state)
    return new Promise<DesktopUpdate>((resolve) => {
      this.heard = (update) => update.state === 'downloading' && resolve(update)
      void this.updates.look().then(resolve)
    }).finally(() => (this.heard = null))
  }

  private show(update: DesktopUpdate) {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send('desktop:update', update)
  }
}

function found(update: DesktopUpdate): [string, string] {
  switch (update.state) {
    case 'off':
      return ['This copy doesn’t update itself', 'It was built on somebody’s own Mac. The download at usual.dev/bot does.']
    case 'failed':
      return ['Couldn’t get the update', 'Check your internet connection, then try again.']
    default:
      return ['You have the newest version', `This is Usual Bot ${app.getVersion()}.`]
  }
}
