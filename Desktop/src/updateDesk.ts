import { join } from 'node:path'
import { app, autoUpdater, BrowserWindow, dialog, net, powerMonitor } from 'electron'
import type { DesktopUpdate } from '../../Web/shared/desktopMac.js'
import { safeWords, watch } from '../../Web/src/model/watch/watch.js'
import type { Bundled } from './bundled.js'
import type { PageIPC } from './fromPage.js'
import { isStuck } from './place.js'
import type { SettingsFile } from './settings.js'
import { Updates } from './updates.js'

/** The app's side of its updates: the windows that show one, the menu's Check for Updates, and an app that can't start. */
export class UpdateDesk {
  private readonly updates: Updates
  private heard: ((update: DesktopUpdate) => void) | null = null
  private betas: boolean | null = null
  /** The windows whose page has a call or dictation on. */
  private readonly busy = new Set<number>()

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
    // Once a minute is soon enough after 15 away.
    setInterval(() => {
      if (this.updates.state.state !== 'ready') return
      this.updates.installWhileAway({ idleMs: powerMonitor.getSystemIdleTime() * 1000, inFront: BrowserWindow.getFocusedWindow() !== null, busy: this.busy.size > 0 })
    }, 60_000)
  }

  serve(ipc: PageIPC) {
    ipc.handle<DesktopUpdate>('desktop:update', { state: 'idle' }, () => this.updates.state)
    ipc.on('desktop:update-install', () => this.updates.install())
    ipc.on('desktop:busy', (busy, sender) => {
      if (busy !== true) return void this.busy.delete(sender.id)
      this.busy.add(sender.id)
      sender.once('destroyed', () => this.busy.delete(sender.id))
    })
  }

  /** What this Mac should have depends on whether it gets betas. */
  noteBetas(isOn: boolean) {
    if (this.betas !== null && this.betas !== isOn) void this.updates.lookAgain()
    this.betas = isOn
  }

  /** At the start: offers to move the app when no update could go in where it is. `true` when it moved. */
  async moved(): Promise<boolean> {
    return this.isStuck && (await askToMove())
  }

  /** Check for Updates in the menu: it always says what it found. */
  async check(reveal: () => void) {
    if (this.isStuck) return void (await askToMove())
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

  private get isStuck(): boolean {
    // The program is three folders down in Usual Bot.app.
    return this.updates.state.state !== 'off' && isStuck(join(app.getPath('exe'), '..', '..', '..'), app.isInApplicationsFolder())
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

/** `true` when the app moved: it opens from Applications, and this one quits. */
async function askToMove(): Promise<boolean> {
  const { response } = await dialog.showMessageBox({
    message: 'Move Usual Bot to your Applications folder?',
    detail: 'It can’t update itself from where it is now.',
    buttons: ['Move to Applications', 'Not Now'],
    cancelId: 1
  })
  if (response !== 0) return false
  try {
    const isMoved = app.moveToApplicationsFolder()
    watch('place.moved', { moved: isMoved })
    return isMoved
  } catch (error) {
    watch('problem.place', { words: safeWords(error) })
    await dialog.showMessageBox({ type: 'error', message: 'Couldn’t move Usual Bot', detail: 'Quit it, drag it to your Applications folder in Finder, then open it from there.' })
    return false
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
