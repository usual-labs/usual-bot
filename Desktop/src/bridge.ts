import { app, BrowserWindow, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, nativeImage, nativeTheme, Notification, shell } from 'electron'
import type { DesktopNotificationAnswer, ShownDesktopNotification } from '../../Web/shared/desktop.js'
import { stopwatch, watch } from '../../Web/src/model/watch/watch.js'
import type { Keychain } from './keychain.js'
import { notificationFrom } from './notificationData.js'
import { isOwn } from './policy.js'
import { hermesHere, macName } from './thisMac.js'

/**
 * The app's half of the page's bridge (preload.cts): the Dock's count, appearance, and the page's
 * own alerts as Mac notifications. Only the app's own page is heard.
 */
export interface BridgeOptions {
  origin: string
  /** The smoke test: nothing shows. */
  hidden: boolean
  /** Null in the demo and the smoke test, which keep no sign-ins. */
  keychain: Keychain | null
  /** Brings a window to the front: the one that showed a notification, or the main one. */
  reveal: (window: BrowserWindow | null) => BrowserWindow | null
  /** The main window, hidden or not. */
  main: () => BrowserWindow | null
}

const hermesSettings = 'hermes://open/settings'

interface Shown {
  notification: Notification
  data: Record<string, unknown>
  window: BrowserWindow | null
}

export function startBridge(options: BridgeOptions) {
  const shown = new Map<string, Shown>()
  const fromPage = (event: IpcMainEvent | IpcMainInvokeEvent) => isOwn(event.senderFrame?.url ?? '', options.origin)

  ipcMain.on('desktop:badge', (event, count: unknown) => {
    if (!fromPage(event) || typeof count !== 'number' || !Number.isFinite(count)) return
    app.dock?.setBadge(count > 0 ? String(Math.round(count)) : '')
  })

  ipcMain.on('desktop:appearance', (event, choice: unknown) => {
    if (!fromPage(event) || (choice !== 'system' && choice !== 'light' && choice !== 'dark')) return
    nativeTheme.themeSource = choice
  })

  ipcMain.on('desktop:notify', (event, raw: unknown) => {
    if (!fromPage(event)) return
    const note = notificationFrom(raw)
    if (!note) return
    shown.get(note.tag)?.notification.close()
    shown.delete(note.tag)
    if (options.hidden || !Notification.isSupported()) return
    const window = BrowserWindow.fromWebContents(event.sender)
    const notification = new Notification({
      title: note.title,
      body: note.body,
      silent: note.silent,
      ...(note.subtitle ? { subtitle: note.subtitle } : {}),
      ...(note.icon ? { icon: nativeImage.createFromDataURL(note.icon) } : {}),
      ...(note.actions ? { actions: note.actions.map(({ title }) => ({ type: 'button' as const, text: title })) } : {}),
      ...(note.reply ? { hasReply: true, replyPlaceholder: note.reply } : {})
    })
    const entry: Shown = { notification, data: note.data, window }
    const ms = stopwatch()
    notification.on('show', () => watch('alert.shown', { ms: ms(), windows: BrowserWindow.getAllWindows().filter((other) => other.isVisible()).length }))
    notification.on('failed', () => watch('problem.alert', { ms: ms() }))
    notification.on('click', () => {
      watch('alert.clicked', { after_ms: ms() })
      shown.delete(note.tag)
      const target = options.reveal(entry.window && !entry.window.isDestroyed() ? entry.window : null)
      target?.webContents.send('desktop:notification-click', entry.data)
    })
    // Answered where it is: the page hears it, and no window comes forward.
    const answered = (answer: Omit<DesktopNotificationAnswer, 'data'>) => {
      watch('alert.answered', { after_ms: ms(), typed: answer.text !== undefined })
      if (shown.get(note.tag) === entry) shown.delete(note.tag)
      const page = window && !window.isDestroyed() ? window : options.main()
      page?.webContents.send('desktop:notification-answer', { data: entry.data, ...answer } satisfies DesktopNotificationAnswer)
    }
    notification.on('action', ({ actionIndex }) => {
      const action = note.actions?.[actionIndex]?.action
      if (action) answered({ action })
    })
    notification.on('reply', ({ reply }) => answered({ text: reply }))
    notification.on('close', () => {
      if (shown.get(note.tag) === entry) shown.delete(note.tag)
    })
    shown.set(note.tag, entry)
    notification.show()
  })

  ipcMain.handle('desktop:shown-notifications', (event): ShownDesktopNotification[] => {
    if (!fromPage(event)) return []
    return [...shown].map(([tag, entry]) => ({ tag, data: entry.data }))
  })

  ipcMain.handle('desktop:keychain-waiting', (event) => fromPage(event) && (options.keychain?.waiting ?? false))

  ipcMain.handle('desktop:hermes-app', (event) => fromPage(event) && app.getApplicationNameForProtocol(hermesSettings) !== '')
  ipcMain.on('desktop:hermes-settings', (event) => {
    if (fromPage(event)) void shell.openExternal(hermesSettings).catch(() => undefined)
  })

  ipcMain.handle('desktop:hermes-here', (event) => (fromPage(event) ? hermesHere() : null))
  ipcMain.handle('desktop:mac-name', (event) => (fromPage(event) ? macName() : null))

  // The Keychain is asked once per launch (keychain.ts): asking again is opening the app again.
  ipcMain.on('desktop:relaunch', (event) => {
    if (!fromPage(event)) return
    app.relaunch()
    app.quit()
  })

  ipcMain.on('desktop:close-notification', (event, tag: unknown) => {
    if (!fromPage(event) || typeof tag !== 'string') return
    shown.get(tag)?.notification.close()
    shown.delete(tag)
  })
}
