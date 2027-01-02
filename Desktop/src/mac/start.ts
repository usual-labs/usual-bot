import { existsSync } from 'node:fs'
import { app, globalShortcut, shell, systemPreferences } from 'electron'
import type { DesktopGlance, DesktopQuickKey, DesktopQuickKeyChange } from '../../../Web/shared/desktopMac.js'
import { watch } from '../../../Web/src/model/watch/watch.js'
import type { Bundled } from '../bundled.js'
import type { PageIPC } from '../fromPage.js'
import type { SettingsFile } from '../settings.js'
import type { Windows } from '../windows.js'
import { Extras } from './extras.js'
import { glanceFrom, noGlance, widgetGlance } from './glance.js'
import { Grabs } from './grabs.js'
import { Helper, helperPath } from './helper.js'
import { Photos } from './photos.js'
import type { LinkQueue } from './incoming.js'
import { talkKeyLabels } from './holdTimer.js'
import { startAtMac } from './atMac.js'
import { readLockOwner, startLock } from './lockDesk.js'
import type { Sealer } from './lockFile.js'
import { choicesOf } from '../choices.js'
import { MenuBarItem } from './menuBarItem.js'
import { QuickKey } from './quickKey.js'
import { QuickPanel } from './quickPanel.js'
import { SpeechDesk } from './speech.js'
import { Talk } from './talk.js'

export interface MacParts {
  panel: QuickPanel
  /** Shows the main window at an address of the page's. */
  openPath: (path: string) => void
  /** What each process takes, in MB, as Activity Monitor says; empty without the helper. */
  footprints: (pids: number[]) => Promise<ReadonlyMap<number, number>>
  /** Settings › General › Show in menu bar. */
  showMenuBarItem: (on: boolean) => void
}

export interface MacOptions {
  windows: Windows
  settings: SettingsFile
  ipc: PageIPC
  bundled: Bundled
  origin: string
  preload: string
  /** Where the app lock's setting is kept, sealed with the Keychain; `null` for the demo and the smoke test. */
  lock: { path: string; keychain: Sealer | null }
  links: LinkQueue
  quiet: boolean
}

/** What the Mac has around the window: the lock, the ⌥Space panel, push to talk, the menu bar item and Apple's extras. */
export function startMac(options: MacOptions): MacParts {
  const { windows, settings, ipc, origin, preload } = options
  const page = { origin, preload }
  let glance: DesktopGlance = noGlance

  const helper: Helper = new Helper({
    ready: () => {
      void readLockOwner(lock, helper)
      void quickKey.take()
      void talk.watchKey()
      void extras.openFolder()
    },
    key: (reply) => talk.heard(reply),
    speech: (reply) => speech.heard(reply),
    stopped: () => speech.helperStopped()
  })
  // macOS stops a program that asks for Speech Recognition when the app it's part of doesn't say
  // what for, and in a checkout that app is Electron's own.
  const microphone = {
    status: () => {
      const status = systemPreferences.getMediaAccessStatus('microphone')
      return status === 'granted' ? 'allowed' : status === 'not-determined' ? 'undecided' : 'denied'
    },
    ask: () => systemPreferences.askForMediaAccess('microphone')
  } as const
  const speech = new SpeechDesk(ipc, helper, microphone, app.isPackaged && !options.quiet && existsSync(helperPath()), (pane) => void shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${pane}`))
  startAtMac(ipc)
  const lock = startLock({ ipc, helper, ...options.lock, panelIsOpen: () => panel.isOpen, changed: () => refresh() })
  const panel: QuickPanel = new QuickPanel(windows, page, helper, ipc, () => lock, () => quickKey.label)
  const quickKey: QuickKey = new QuickKey(
    {
      register: (accelerator) => globalShortcut.register(accelerator, () => panel.toggle()),
      unregister: (accelerator) => globalShortcut.unregister(accelerator),
      optionSpaceTaken: async () => (await helper.ask('optionSpace'))?.optionSpaceTaken ?? false
    },
    settings,
    () => {
      watch('panel.key', { key: quickKey.label ?? 'none', problem: quickKey.problem !== null })
      refresh()
    }
  )
  ipc.handle<DesktopQuickKey | null>('desktop:quick-key', null, () => quickKey.state)
  ipc.handle<DesktopQuickKey | null>('desktop:quick-key-change', null, async (change) => {
    if (!options.quiet && change && typeof change === 'object') await quickKey.change(change as DesktopQuickKeyChange)
    return quickKey.state
  })
  const talk: Talk = new Talk(ipc, windows, page, helper, settings, () => lock, () => grabs.askOnce('inputMonitoring'), () => refresh())
  const grabs: Grabs = new Grabs(ipc, helper, panel, settings, (permission) => {
    if (permission === 'inputMonitoring') talk.checkAgain()
  })
  new Photos(ipc)
  const openPath = (path: string) => {
    if (!/^\/(?!\/)/.test(path)) return
    panel.close('open')
    windows.reveal()
    // `/` is wherever you were.
    if (path !== '/') windows.mainContents?.send('desktop:open', path)
  }
  const extras: Extras = new Extras(ipc, options.bundled, helper, () => windows.mainContents, options.links, { openPath, panel: () => panel.show() })

  ipc.on('desktop:open', (path) => typeof path === 'string' && openPath(path))

  // The smoke test shares the Mac with whoever uses it: no keys, no menu bar item, no helper.
  const command = (name: string) => {
    windows.reveal()
    windows.mainContents?.send('desktop:command', name)
  }
  const makeItem = () =>
    new MenuBarItem({
      openPath,
      answer: (answer) => {
        watch('menubar.answered', { choice: answer.choice })
        windows.mainContents?.send('desktop:answer', answer)
      },
      unlock: () => void lock.unlock(),
      showPanel: () => panel.show(),
      showApp: () => void windows.reveal(),
      showSettings: () => command('settings'),
      reportProblem: () => command('reportProblem')
    })
  // The smoke test has none; turned off in Settings, the Dock is the way in.
  let item: MenuBarItem | null = options.quiet || !choicesOf(settings.get()).menuBar ? null : makeItem()
  const refresh = () => {
    const { key, status } = talk
    const hold = key === null ? null : status === 'watching' ? `Hold ${talkKeyLabels[key]} to Talk` : status === 'needsPermission' ? 'Hold to Talk needs Input Monitoring, in Settings' : null
    item?.show({ glance, isLocked: lock.isLocked, panelKey: quickKey.label, talk: hold })
  }
  ipc.on('desktop:glance', (raw) => {
    glance = glanceFrom(raw)
    watch('glance', { waiting: glance.waiting.length, working: glance.working.length, online: glance.online })
    refresh()
    extras.share(widgetGlance(glance))
  })

  refresh()
  if (!options.quiet) {
    helper.start()
    // The panel's page loads once the main window's has the processor to itself no more.
    setTimeout(() => panel.prepare(), 5_000)
    app.on('did-become-active', () => {
      talk.checkAgain()
      // Only once it had to settle for another key.
      if (!quickKey.settled) void quickKey.take()
    })
    app.on('will-quit', () => {
      globalShortcut.unregisterAll()
      helper.stop()
    })
  }
  return {
    panel,
    openPath,
    showMenuBarItem(on) {
      if (options.quiet || on === (item !== null)) return
      if (on) {
        item = makeItem()
        refresh()
      } else {
        item?.destroy()
        item = null
      }
    },
    async footprints(pids) {
      const memory = (await helper.ask('memory', { pids }))?.memory ?? []
      return new Map(memory.flatMap((size, index) => (size > 0 ? [[pids[index]!, size] as const] : [])))
    }
  }
}
