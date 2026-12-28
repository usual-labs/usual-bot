/**
 * Usual Bot Desktop, an experiment: the web client (Web/) in a Mac window. The app runs the web
 * client's own server on a loopback port, lets only its own window reach it, and shows the page.
 * docs/agents/desktop.md has the why and the traps.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, safeStorage, session } from 'electron'
import { stopwatch, watch } from '../../Web/src/model/watch/watch.js'
import { readBundled } from './bundled.js'
import { desktopCookie } from './cookie.js'
import { startBridge } from './bridge.js'
import { chromiumOptions, launchFrom } from './env.js'
import { openFrontDoor } from './frontDoor.js'
import { Graphics } from './graphics.js'
import { PageIPC } from './fromPage.js'
import { startHandOff } from './handOff.js'
import { Keychain } from './keychain.js'
import { LinkQueue } from './mac/incoming.js'
import { startMac } from './mac/start.js'
import { MenuBar } from './menu.js'
import { recentPages } from './pageAddress.js'
import { askForPage } from './pagePrompt.js'
import { grantPagePermissions } from './permissions.js'
import { type RunningServer, startServer, webBuilt } from './server.js'
import { SettingsFile } from './settings.js'
import { TrialsDesk } from './trials/desk.js'
import { RunsFile } from './trials/runsFile.js'
import { Updates } from './updates.js'
import { countUsage } from './usage.js'
import { recordsNow, startDiagnostics } from './watch/diagnosticsDesk.js'
import { stackFeature } from './watch/freezes.js'
import { type LogFile } from './watch/logFile.js'
import { startPageLog } from './watch/pageLog.js'
import { sinceLaunch, startLog, startSamples, watchGraphics, watchPower } from './watch/watchApp.js'
import { Windows } from './windows.js'

const bundled = readBundled(app.getAppPath())
const launch = launchFrom(process.env)
if (bundled.demo) launch.demo = true

// Each kind of run keeps everything apart: the page's storage, the server's sign-ins, the window's
// place and the one-instance lock. A demo never sees real sign-ins.
if (launch.dataDir) app.setPath('userData', launch.dataDir)
else if (launch.demo) app.setPath('userData', join(app.getPath('appData'), 'Usual Bot Desktop Demo'))

const options = app.isPackaged ? chromiumOptions(process.argv.slice(1)) : []
if (options.length > 0) {
  // Before Chromium acts on them. The build closes Node's own ways in (scripts/fuses.mjs).
  console.error(`Usual Bot Desktop doesn’t open with options (${options.join(', ')}). Open it without them.`)
  app.exit(1)
} else if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // Each kind of run has its own logs too: a demo's never mix with a real day's, and the smoke test
  // leaves none in ~/Library.
  const logs = launch.dataDir ? join(launch.dataDir, 'Logs') : join(homedir(), 'Library', 'Logs', 'Usual Bot Desktop', ...(launch.demo ? ['Demo'] : []))
  const settings = new SettingsFile(join(app.getPath('userData'), 'desktop.json'))
  // Now, not once it's ready: macOS hands over the link that started the app while it starts.
  const links = new LinkQueue()
  app.on('open-url', (event, link) => {
    event.preventDefault()
    links.came(link)
  })
  const log = startLog(logs, recordsNow(settings))
  // Both before Chromium starts.
  app.commandLine.appendSwitch('enable-features', stackFeature)
  const graphics = new Graphics(settings, process.versions.electron)
  if (graphics.isOff) app.disableHardwareAcceleration()
  watchGraphics(graphics)
  void run(log, settings, links, graphics)
}

async function run(log: LogFile, settings: SettingsFile, links: LinkQueue, graphics: Graphics) {
  // Out of the Dock and never in front: the smoke test runs while you work.
  if (launch.hidden) app.dock?.hide()
  await app.whenReady()
  watch('start.ready', { ms: sinceLaunch() })
  watchPower()
  if (launch.hidden) app.setActivationPolicy('accessory')
  app.setAboutPanelOptions({
    applicationName: 'Usual Bot Desktop',
    applicationVersion: app.getVersion(),
    version: `Electron ${process.versions.electron}`,
    credits: 'An experiment: Usual Bot for the web in a Mac window. Not affiliated with Nous Research.'
  })

  // The packaged app carries the web client's built files in `web/`; a checkout uses Web/ beside it.
  const webDir = app.isPackaged ? join(app.getAppPath(), 'web') : join(app.getAppPath(), '..', 'Web')
  if (!webBuilt(webDir)) return fail(`The web client isn’t built in ${webDir}. Run \`pnpm dev\` in Desktop/, which builds it.`)

  const windows: { current: Windows | null } = { current: null }
  // The demo keeps no sign-ins, and the smoke test must never meet a Keychain prompt.
  const keychain =
    launch.demo || launch.hidden
      ? null
      : new Keychain(safeStorage, (waiting) => {
          for (const window of BrowserWindow.getAllWindows()) window.webContents.send('desktop:keychain-waiting', waiting)
        })
  let server: RunningServer
  const serverMs = stopwatch()
  try {
    server = await startServer({
      webDir,
      dataDir: join(app.getPath('userData'), 'Server'),
      demo: launch.demo,
      keychain,
      onExit: (code) => {
        watch('server.exit', { code, quitting: windows.current?.quitting ?? false })
        if (windows.current?.quitting) return
        fail(`Usual Bot Desktop’s server stopped (exit code ${code}). Open the app again.`)
      }
    })
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error))
  }
  watch('start.server', { ms: serverMs(), at_ms: sinceLaunch() })

  // The windows load the front door, which passes the API to the server and may take the screens from another.
  const door = await openFrontDoor({ api: server.origin, page: launch.page ?? settings.get().page ?? null, port: settings.get().port })
  if (door.port !== settings.get().port) settings.set({ port: door.port })

  // The secret goes with every request and socket from the app's windows, and on to the server alone.
  const ownSession = session.defaultSession
  await ownSession.cookies.set({ url: door.origin, name: desktopCookie, value: server.secret, httpOnly: true, sameSite: 'strict' })
  grantPagePermissions(ownSession, door.origin)

  const preload = join(import.meta.dirname, 'preload.cjs')
  const all = new Windows({ origin: door.origin, preload, settings, hidden: launch.hidden, painting: launch.painting })
  windows.current = all
  const ipc = new PageIPC(door.origin)
  startPageLog(ipc, log, (contents) => all.kindOf(contents), () => all.mainContents)
  startDiagnostics({ ipc, log, settings, windows: () => windows.current })
  countUsage(ipc, settings, app.isPackaged && !launch.demo && !launch.hidden)
  let trials: TrialsDesk | null = null
  const mac = startMac({ windows: all, settings, ipc, bundled, origin: door.origin, preload, lock: { path: join(app.getPath('userData'), 'lock.json'), keychain }, links, trials: () => trials, quiet: launch.hidden })
  trials = new TrialsDesk(ipc, new RunsFile(join(app.getPath('userData'), 'trials.json')), () => all.mainContents, mac.refresh, !launch.hidden)
  const updates = new Updates(
    ipc,
    bundled,
    (update) => {
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send('desktop:update', update)
    },
    () => (all.quitting = true)
  )
  startHandOff(ipc)
  ipc.handle('desktop:zoom', 1, () => all.zoom)
  ipc.on('desktop:zoom-choose', (step) => typeof step === 'number' && all.setZoom(step))
  startBridge({ origin: door.origin, hidden: launch.hidden, keychain, reveal: (window) => all.reveal(window), main: () => all.main })
  const loadScreensFrom = (page: string | null) => {
    door.page = page
    settings.set({ page, ...(page === null ? {} : { pages: recentPages(page, settings.get().pages ?? []) }) })
    menuBar.build()
    all.reload()
  }
  const menuBar = new MenuBar(
    all,
    {
      get current() {
        return door.page
      },
      get recent() {
        return settings.get().pages ?? []
      },
      choose: loadScreensFrom,
      showTrials: () => all.openTrials(),
      showPanel: () => mac.panel.show(),
      checkForUpdate: () => {
        updates.check()
        all.openTrials()
      },
      restartWithGraphics: graphics.isOff
        ? () => {
            graphics.turnOn()
            app.relaunch()
            app.quit()
          }
        : null,
      ask: () => void askForPage(all.front(), door.page ?? settings.get().pages?.[0] ?? '').then((address) => address !== null && loadScreensFrom(address))
    },
    ipc
  )
  all.createMain()
  all.reopenChats()
  startSamples(mac.footprints)

  app.on('second-instance', () => all.reveal())
  app.on('activate', () => all.reveal())
  app.on('before-quit', () => {
    all.quitting = true
    settings.flush()
    // This launch's secret is worthless after it; the cookie goes anyway.
    void ownSession.cookies.remove(door.origin, desktopCookie)
  })
  app.on('will-quit', () => {
    door.close()
    server.process.kill()
    // Chromium's shutdown waits for a Keychain read still out, and so for the person to answer
    // macOS's prompt: Quit must not. Settings are written (before-quit); nothing else is left.
    if (keychain?.busy) process.kill(process.pid, 'SIGKILL')
  })
  // Windows close; the app stays, as Mac apps do.
  app.on('window-all-closed', () => undefined)
}

function fail(message: string) {
  watch('problem.start', { ms: sinceLaunch() })
  console.error(`[usual-bot-desktop] ${message}`)
  if (!launch.hidden) dialog.showErrorBox('Usual Bot Desktop can’t start', message)
  app.exit(1)
}
