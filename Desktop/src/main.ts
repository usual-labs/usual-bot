/**
 * Usual Bot Desktop, an experiment: the web client (Web/) in a Mac window. The app runs the web
 * client's own server on a loopback port, lets only its own window reach it, and shows the page.
 * docs/agents/desktop.md has the why and the traps.
 */
import { join } from 'node:path'
import { app, BrowserWindow, dialog, safeStorage, session } from 'electron'
import { desktopCookie } from './cookie.js'
import { startBridge } from './bridge.js'
import { launchFrom } from './env.js'
import { openFrontDoor } from './frontDoor.js'
import { Keychain } from './keychain.js'
import { buildMenu } from './menu.js'
import { recentPages } from './pageAddress.js'
import { askForPage } from './pagePrompt.js'
import { grantPagePermissions } from './permissions.js'
import { type RunningServer, startServer, webBuilt } from './server.js'
import { SettingsFile } from './settings.js'
import { Windows } from './windows.js'

const launch = launchFrom(process.env)

// Each kind of run keeps everything apart: the page's storage, the server's sign-ins, the window's
// place and the one-instance lock. A demo never sees real sign-ins.
if (launch.dataDir) app.setPath('userData', launch.dataDir)
else if (launch.demo) app.setPath('userData', join(app.getPath('appData'), 'Usual Bot Desktop Demo'))

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  void run()
}

async function run() {
  // Out of the Dock and never in front: the smoke test runs while you work.
  if (launch.hidden) app.dock?.hide()
  await app.whenReady()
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
  try {
    server = await startServer({
      webDir,
      dataDir: join(app.getPath('userData'), 'Server'),
      demo: launch.demo,
      keychain,
      onExit: (code) => {
        if (windows.current?.quitting) return
        fail(`Usual Bot Desktop’s server stopped (exit code ${code}). Open the app again.`)
      }
    })
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error))
  }

  // The windows load the front door, which passes the API to the server and may take the screens from another.
  const settings = new SettingsFile(join(app.getPath('userData'), 'desktop.json'))
  const door = await openFrontDoor({ api: server.origin, page: launch.page ?? settings.get().page ?? null, port: settings.get().port })
  if (door.port !== settings.get().port) settings.set({ port: door.port })

  // The secret goes with every request and socket from the app's windows, and on to the server alone.
  const ownSession = session.defaultSession
  await ownSession.cookies.set({ url: door.origin, name: desktopCookie, value: server.secret, httpOnly: true, sameSite: 'strict' })
  grantPagePermissions(ownSession, door.origin)

  const all = new Windows({ origin: door.origin, preload: join(import.meta.dirname, 'preload.cjs'), settings, hidden: launch.hidden, painting: launch.painting })
  windows.current = all
  startBridge({ origin: door.origin, hidden: launch.hidden, keychain, reveal: (window) => all.reveal(window) })
  const showMenu = () =>
    buildMenu(all, {
      current: door.page,
      recent: settings.get().pages ?? [],
      choose: loadScreensFrom,
      ask: () => void askForPage(all.front(), door.page ?? settings.get().pages?.[0] ?? '').then((address) => address !== null && loadScreensFrom(address))
    })
  const loadScreensFrom = (page: string | null) => {
    door.page = page
    settings.set({ page, ...(page === null ? {} : { pages: recentPages(page, settings.get().pages ?? []) }) })
    showMenu()
    all.reload()
  }
  showMenu()
  all.createMain()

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
  console.error(`[usual-bot-desktop] ${message}`)
  if (!launch.hidden) dialog.showErrorBox('Usual Bot Desktop can’t start', message)
  app.exit(1)
}
