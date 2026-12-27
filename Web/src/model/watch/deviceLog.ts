/**
 * The page's lines to the app's log on disk (Desktop/src/watch), and, in the main window, the
 * app's own lines back, so a running trial measures both. Only in Usual Bot Desktop.
 */
import type { DesktopLogLine, DesktopTrials } from '@shared/desktopTrials'
import { onWatch, watch } from '@/model/watch/watch'

const everyMs = 500
const most = 200

type LogBridge = Pick<DesktopTrials, 'log' | 'onLines' | 'window'>

/** Returns the way to stop. */
export function sendLog(bridge: LogBridge): () => void {
  let waiting: DesktopLogLine[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  /** A line from the app is on disk already: sent back, it would go round for ever. */
  let fromApp = false
  const flush = () => {
    if (timer) clearTimeout(timer)
    timer = null
    if (waiting.length === 0) return
    bridge.log(waiting)
    waiting = []
  }
  const stops = [
    onWatch((line) => {
      if (fromApp) return
      waiting.push({ at: line.at, event: line.event, fields: { ...line.fields } })
      // A failure goes at once: the page may be about to go.
      if (waiting.length >= most || line.event.startsWith('problem.')) flush()
      else timer ??= setTimeout(flush, everyMs)
    })
  ]
  if (bridge.window === 'main') {
    stops.push(
      bridge.onLines((lines) => {
        fromApp = true
        try {
          for (const line of lines) watch(line.event, line.fields, line.at)
        } finally {
          fromApp = false
        }
      })
    )
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flush)
    stops.push(() => window.removeEventListener('pagehide', flush))
  }
  return () => {
    flush()
    for (const stop of stops) stop()
  }
}
