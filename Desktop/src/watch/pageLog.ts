import { shell } from 'electron'
import { onWatch, watch, type WatchLine } from '../../../Web/src/model/watch/watch.js'
import type { DesktopWindowKind } from '../../../Web/shared/desktopTrials.js'
import type { PageIPC } from '../fromPage.js'
import { type LogFile, pageLines } from './logFile.js'

/**
 * The pages' lines into the log, and everybody else's lines to the main window, whose page measures
 * the running trial (Web/src/features/trials): it alone lives as long as the app.
 */
export function startPageLog(ipc: PageIPC, log: LogFile, kindOf: (contents: Electron.WebContents) => DesktopWindowKind | null, main: () => Electron.WebContents | null) {
  let fromMain = false
  let waiting: WatchLine[] = []
  let timer: ReturnType<typeof setTimeout> | null = null

  ipc.on('desktop:log', (raw, sender) => {
    const kind = kindOf(sender)
    fromMain = kind === 'main'
    try {
      for (const line of pageLines(raw, fromMain ? null : (kind ?? 'other'))) watch(line.event, line.fields, line.at)
    } finally {
      fromMain = false
    }
  })

  onWatch((line) => {
    if (fromMain) return
    waiting.push(line)
    timer ??= setTimeout(() => {
      timer = null
      const lines = waiting
      waiting = []
      main()?.send('desktop:lines', lines)
    }, 1_000)
  })

  ipc.on('desktop:show-log', () => {
    log.flush()
    shell.showItemInFolder(log.path)
  })
}
