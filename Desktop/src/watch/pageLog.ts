import { watch } from '../../../Web/src/model/watch/watch.js'
import type { DesktopWindowKind } from '../../../Web/shared/desktopMac.js'
import type { PageIPC } from '../fromPage.js'
import { pageLines } from './logFile.js'

/** The pages' lines into the log: a window that isn't the main one is named in its. */
export function startPageLog(ipc: PageIPC, kindOf: (contents: Electron.WebContents) => DesktopWindowKind | null) {
  ipc.on('desktop:log', (raw, sender) => {
    const kind = kindOf(sender)
    for (const line of pageLines(raw, kind === 'main' ? null : (kind ?? 'other'))) watch(line.event, line.fields, line.at)
  })
}
