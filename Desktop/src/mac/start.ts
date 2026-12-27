import { app, globalShortcut } from 'electron'
import type { DesktopGlance } from '../../../Web/shared/desktopTrials.js'
import { watch } from '../../../Web/src/model/watch/watch.js'
import type { Bundled } from '../bundled.js'
import type { PageIPC } from '../fromPage.js'
import type { SettingsFile } from '../settings.js'
import type { TrialsDesk } from '../trials/desk.js'
import type { Windows } from '../windows.js'
import { Extras } from './extras.js'
import { glanceFrom, noGlance } from './glance.js'
import { Grabs } from './grabs.js'
import { Helper } from './helper.js'
import { talkKeyLabels } from './holdTimer.js'
import { MenuBarItem } from './menuBarItem.js'
import { QuickPanel } from './quickPanel.js'
import { Talk } from './talk.js'

export interface MacParts {
  panel: QuickPanel
  /** Draws the menu bar item again: a trial started or ended. */
  refresh: () => void
  /** Shows the main window at an address of the page's. */
  openPath: (path: string) => void
}

/** What the Mac has around the window: the ⌥Space panel, push to talk, the menu bar item and Apple's extras. */
export function startMac(options: { windows: Windows; settings: SettingsFile; ipc: PageIPC; bundled: Bundled; origin: string; preload: string; trials: () => TrialsDesk | null; quiet: boolean }): MacParts {
  const { windows, settings, ipc, origin, preload } = options
  const page = { origin, preload }
  let glance: DesktopGlance = noGlance

  const helper: Helper = new Helper(
    (reply) => talk.heard(reply),
    () => {
      takePanelKey()
      void talk.watchKey()
    }
  )
  const panel = new QuickPanel(windows, page, helper, ipc)
  const takePanelKey = () => void panel.takeKey().then(() => refresh())
  const talk = new Talk(ipc, windows, page, helper, settings, () => refresh())
  new Grabs(ipc, helper, panel, settings, (permission) => {
    if (permission === 'inputMonitoring') talk.checkAgain()
  })
  const openPath = (path: string) => {
    if (!/^\/(?!\/)/.test(path)) return
    panel.close('open')
    windows.reveal()
    // `/` is wherever you were.
    if (path !== '/') windows.mainContents?.send('desktop:open', path)
  }
  const extras = new Extras(ipc, options.bundled, helper, () => windows.mainContents, openPath)

  ipc.on('desktop:open', (path) => typeof path === 'string' && openPath(path))

  // The smoke test shares the Mac with whoever uses it: no keys, no menu bar item, no helper.
  const item = options.quiet
    ? null
    : new MenuBarItem({
        openPath,
        showPanel: () => panel.show(),
        showApp: () => void windows.reveal(),
        openTrials: () => windows.openTrials(),
        mark: () => options.trials()?.mark()
      })
  const refresh = () => {
    const { key, status } = talk
    const hold = key === null ? null : status === 'watching' ? `Hold ${talkKeyLabels[key]} to Talk` : status === 'needsPermission' ? 'Hold to Talk needs Input Monitoring, in Trials' : null
    item?.show({ glance, panelKey: panel.key, talk: hold, trial: options.trials()?.running ?? null })
  }
  ipc.on('desktop:glance', (raw) => {
    glance = glanceFrom(raw)
    watch('glance', { waiting: glance.waiting.length, working: glance.working.length, online: glance.online })
    refresh()
    extras.share(glance)
  })

  refresh()
  if (!options.quiet) {
    helper.start()
    // The panel's page loads once the main window's has the processor to itself no more.
    setTimeout(() => panel.prepare(), 5_000)
    app.on('did-become-active', () => {
      talk.checkAgain()
      // Only once it had to settle for the other key.
      if (panel.key !== '⌥Space') takePanelKey()
    })
    app.on('will-quit', () => {
      globalShortcut.unregisterAll()
      helper.stop()
    })
  }
  return { panel, refresh, openPath }
}
