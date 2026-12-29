/**
 * Starts the log in each of the Mac app's windows, before anything else in the page
 * (main.tsx). What needs the app's model starts with it (DesktopHosts.tsx).
 */
import { isOwnWindow } from '@/lib/ownWindow'
import { sendLog } from '@/model/watch/deviceLog'
import { watchPage, watchSockets } from '@/model/watch/pageWatch'
import { watch } from '@/model/watch/watch'
import type { DesktopMac } from '@shared/desktopMac'

export function startWatching(bridge: DesktopMac) {
  sendLog(bridge)
  watchPage()
  if (bridge.window === 'main' || isOwnWindow()) watchSockets()
  watch('page.started', { window: bridge.window, ms: Math.round(performance.now()) })
}
