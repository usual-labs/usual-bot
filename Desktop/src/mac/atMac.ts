import { BrowserWindow, powerMonitor } from 'electron'
import { watch } from '../../../Web/src/model/watch/watch.js'
import type { PageIPC } from '../fromPage.js'

/** Reading or watching something takes a while without input. A Mac that's really left locks, or gets here. */
const leftAfterSeconds = 10 * 60
const lookEveryMs = 5_000

/**
 * Whether you're at this Mac, in any app: then it hears first and your iPhone waits (`NotificationCenter`).
 * The page can't tell, as it sees only what's done in its own windows.
 */
export function startAtMac(ipc: PageIPC) {
  const look = () => !['idle', 'locked'].includes(powerMonitor.getSystemIdleState(leftAfterSeconds))
  let isAt = look()
  const say = (now: boolean) => {
    if (now === isAt) return
    isAt = now
    watch(now ? 'mac.back' : 'mac.left')
    for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send('desktop:at-mac', now)
  }
  setInterval(() => say(look()), lookEveryMs)
  powerMonitor.on('lock-screen', () => say(false))
  powerMonitor.on('suspend', () => say(false))
  powerMonitor.on('unlock-screen', () => say(look()))
  powerMonitor.on('resume', () => say(look()))
  ipc.answerNow('desktop:at-mac-now', false, () => isAt)
}
