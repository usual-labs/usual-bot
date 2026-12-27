/**
 * Starts the log in each of Usual Bot Desktop's windows, before anything else in the page
 * (main.tsx). What needs the app's model starts with it (DesktopHosts.tsx).
 */
import { sendLog } from '@/model/watch/deviceLog'
import { watchPage, watchSockets } from '@/model/watch/pageWatch'
import { watch } from '@/model/watch/watch'
import type { DesktopTrials } from '@shared/desktopTrials'

export function startWatching(bridge: DesktopTrials) {
  sendLog(bridge)
  watchPage()
  if (bridge.window === 'main' || bridge.window === 'chat') watchSockets()
  watch('page.started', { window: bridge.window, ms: Math.round(performance.now()) })
}
