/** The page's lines to the app's log on disk (Desktop/src/watch). Only in the Mac app. */
import type { DesktopLogLine, DesktopMac } from '@shared/desktopMac'
import { onWatch } from '@/model/watch/watch'

const everyMs = 500
const most = 200

type LogBridge = Pick<DesktopMac, 'log'>

/** Returns the way to stop. */
export function sendLog(bridge: LogBridge): () => void {
  let waiting: DesktopLogLine[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  const flush = () => {
    if (timer) clearTimeout(timer)
    timer = null
    if (waiting.length === 0) return
    bridge.log(waiting)
    waiting = []
  }
  const stops = [
    onWatch((line) => {
      waiting.push({ at: line.at, event: line.event, fields: { ...line.fields } })
      // A failure goes at once: the page may be about to go.
      if (waiting.length >= most || line.event.startsWith('problem.')) flush()
      else timer ??= setTimeout(flush, everyMs)
    })
  ]
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flush)
    stops.push(() => window.removeEventListener('pagehide', flush))
  }
  return () => {
    flush()
    for (const stop of stops) stop()
  }
}
