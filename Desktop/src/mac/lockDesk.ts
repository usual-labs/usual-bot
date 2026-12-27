import { uptime } from 'node:os'
import { app, BrowserWindow, powerMonitor, systemPreferences } from 'electron'
import type { DesktopLock, DesktopLockChange } from '../../../Web/shared/desktopTrials.js'
import { watch } from '../../../Web/src/model/watch/watch.js'
import type { PageIPC } from '../fromPage.js'
import { AppLock, lockDelays } from './appLock.js'
import type { Helper } from './helper.js'
import { LockFile, type Sealer } from './lockFile.js'

/** Someone may look for the finger, or type a password. */
const answerMs = 5 * 60_000

/** The lock with the Mac around it: when you leave and come back, who asks, and the pages that cover themselves. */
export function startLock(options: { ipc: PageIPC; helper: Helper; path: string; keychain: Sealer | null; panelIsOpen: () => boolean; changed: () => void }): AppLock {
  const { ipc, helper } = options
  let before: DesktopLock | null = null
  const lock = new AppLock(
    new LockFile(options.path, options.keychain),
    async (reason) => {
      const reply = await helper.ask('unlock', { reason }, answerMs)
      if (reply) return reply.ok === true
      // No helper (a checkout that hasn't built it): Electron's own, which needs Touch ID.
      if (!systemPreferences.canPromptTouchID()) return false
      return systemPreferences.promptTouchID(reason).then(
        () => true,
        () => false
      )
    },
    () => {
      const { state } = lock
      if (before?.isLocked !== state.isLocked) watch(state.isLocked ? 'lock.locked' : 'lock.opened', { delay_s: state.delay })
      before = state
      for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send('desktop:lock', state)
      options.changed()
    },
    // Counts sleep, and doesn't follow a clock set back.
    uptime
  )

  ipc.answerNow('desktop:lock-now', null as DesktopLock | null, () => lock.state)
  ipc.handle('desktop:unlock', false, () => lock.unlock())
  ipc.handle('desktop:lock-change', null as DesktopLock | null, async (raw) => {
    const { isOn, delay } = (raw ?? {}) as DesktopLockChange
    if (delay !== undefined && lockDelays.includes(delay)) await lock.setDelay(delay)
    if (isOn === true) await lock.turnOn()
    if (isOn === false) await lock.turnOff()
    return lock.state
  })

  const back = () => void lock.cameBack().then(() => lock.askIfDue())
  app.on('did-become-active', back)
  // At launch the app is active before there's a window to see the question over.
  app.on('browser-window-focus', back)
  // Used from the panel, the app is in use though another one is in front.
  app.on('did-resign-active', () => {
    if (!options.panelIsOpen()) lock.wentAway()
  })
  powerMonitor.on('lock-screen', () => lock.wentAway())
  powerMonitor.on('suspend', () => lock.wentAway())
  const awake = () => {
    if (BrowserWindow.getFocusedWindow()) back()
    else lock.refresh()
  }
  powerMonitor.on('unlock-screen', awake)
  powerMonitor.on('resume', awake)
  void lock.read()
  return lock
}

/** What this Mac asks for, once the helper runs: Touch ID, or the login password. */
export async function readLockOwner(lock: AppLock, helper: Helper) {
  const reply = await helper.ask('owner')
  if (reply?.ok) lock.setOwner({ canAsk: reply.canAsk === true, method: reply.touchID ? 'touchID' : 'password' })
  else lock.setOwner({ canAsk: true, method: systemPreferences.canPromptTouchID() ? 'touchID' : 'password' })
}
