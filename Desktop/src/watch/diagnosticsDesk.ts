import { execFile, execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { app, BrowserWindow, ShareMenu, shell } from 'electron'
import type { DesktopAbout, DesktopDiagnostics } from '../../../Web/shared/desktop.js'
import { ownWindowSizes } from '../chatWindows.js'
import type { PageIPC } from '../fromPage.js'
import type { SettingsFile } from '../settings.js'
import { snapshotPart } from '../snapshot.js'
import type { Windows } from '../windows.js'
import { CrashReports } from './crashReports.js'
import { type LogFile, logFiles } from './logFile.js'

/** The Mac's model, "Mac15,6": a kind of device, not this one. */
function model(): string {
  try {
    return execFileSync('/usr/sbin/sysctl', ['-n', 'hw.model'], { encoding: 'utf8', timeout: 2_000 }).trim()
  } catch {
    return 'Mac'
  }
}

export const recordsNow = (settings: SettingsFile) => settings.get().records === true

/** The last run's newest lines: this one's file is the newest, so it's the one before. */
function linesBefore(log: LogFile): string[] {
  const before = logFiles(log.folder)
    .map(({ name }) => join(log.folder, name))
    .filter((path) => path !== log.path)
    .at(-1)
  try {
    return before ? readFileSync(before, 'utf8').trimEnd().split('\n').slice(-150) : []
  } catch {
    return []
  }
}

/** Settings › General › Diagnostics, the sidebar's crash card, and what Report a Problem takes from the app. */
export function startDiagnostics({ ipc, log, settings, windows }: { ipc: PageIPC; log: LogFile; settings: SettingsFile; windows: () => Windows | null }) {
  const about: DesktopAbout = { version: app.getVersion(), electron: process.versions.electron, system: `macOS ${process.getSystemVersion()}`, device: model() }
  const crashes = new CrashReports({
    folder: join(app.getPath('userData'), 'Crash Reports'),
    dumps: app.getPath('crashDumps'),
    about,
    lines: () => log.recent,
    linesBefore: () => linesBefore(log),
    keeps: () => settings.get().keepsCrashes !== false,
    changed: () => tell()
  })
  const state = (): DesktopDiagnostics => {
    const files = logFiles(log.folder)
    return {
      records: log.records,
      bytes: files.reduce((sum, file) => sum + file.bytes, 0),
      oldest: files[0] ? Date.parse(files[0].name.slice(0, 19).replace(/T(\d\d)-(\d\d)-(\d\d)/, 'T$1:$2:$3')) : null,
      keepsCrashes: settings.get().keepsCrashes !== false,
      crashes: crashes.list(),
      offer: crashes.offer()
    }
  }
  const tell = () => {
    const now = state()
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send('desktop:diagnostics-changed', now)
  }
  const none: DesktopDiagnostics = { records: false, bytes: 0, oldest: null, keepsCrashes: false, crashes: [], offer: null }

  crashes.launch()
  app.on('will-quit', () => crashes.quit())
  app.on('render-process-gone', (_event, contents, { reason, exitCode }) => {
    // A panel's page comes back unseen: nothing you were using went.
    const kind = windows()?.kindOf(contents)
    if (kind && (kind === 'main' || kind in ownWindowSizes)) crashes.pageCrashed(reason, exitCode)
  })

  ipc.handle('desktop:diagnostics', none, () => {
    log.flush()
    return state()
  })
  ipc.handle('desktop:diagnostics-change', none, (raw) => {
    const { records, keepsCrashes } = (raw ?? {}) as { records?: unknown; keepsCrashes?: unknown }
    if (typeof records === 'boolean') log.records = records
    settings.set({ ...(typeof records === 'boolean' && { records }), ...(typeof keepsCrashes === 'boolean' && { keepsCrashes }) })
    tell()
    return state()
  })
  ipc.handle('desktop:diagnostics-delete', none, () => {
    log.deleteAll()
    crashes.deleteAll()
    return state()
  })
  ipc.handle('desktop:diagnostics-export', false, async () => {
    log.flush()
    const at = new Date()
    const two = (value: number) => String(value).padStart(2, '0')
    const name = `Usual Bot diagnostics ${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}.${two(at.getMinutes())}`
    const working = mkdtempSync(join(app.getPath('temp'), 'usual-bot-'))
    try {
      const inside = join(working, name)
      mkdirSync(inside)
      for (const file of logFiles(log.folder)) copyFileSync(join(log.folder, file.name), join(inside, file.name))
      for (const crash of crashes.list()) {
        const report = crashes.file(crash.id)
        if (report) writeFileSync(join(inside, report.name), report.data)
      }
      // One export at a time is kept: the folder holds the newest.
      const exports = join(app.getPath('userData'), 'Diagnostics Exports')
      rmSync(exports, { recursive: true, force: true })
      mkdirSync(exports, { recursive: true })
      const zip = join(exports, `${name}.zip`)
      await promisify(execFile)('/usr/bin/ditto', ['-c', '-k', '--keepParent', inside, zip])
      shell.showItemInFolder(zip)
      return true
    } catch {
      return false
    } finally {
      rmSync(working, { recursive: true, force: true })
    }
  })
  const shared: string[] = []
  ipc.on('desktop:crash-share', (id, sender) => {
    const report = crashes.file(id)
    if (!report) return
    const folder = mkdtempSync(join(app.getPath('temp'), 'usual-bot-'))
    shared.push(folder)
    const path = join(folder, report.name)
    writeFileSync(path, report.data, { mode: 0o600 })
    new ShareMenu({ filePaths: [path] }).popup({ window: BrowserWindow.fromWebContents(sender) ?? undefined })
  })
  app.on('will-quit', () => shared.forEach((folder) => rmSync(folder, { recursive: true, force: true })))
  ipc.on('desktop:crash-offered', () => crashes.markOffered())

  ipc.handle<Uint8Array | null>('desktop:snapshot', null, async (raw, sender) => {
    const window = BrowserWindow.fromWebContents(sender)
    if (!window?.isVisible() || window.isMinimized()) return null
    const part = snapshotPart(raw, sender.getZoomFactor())
    const picture = await sender.capturePage(part?.area)
    if (picture.isEmpty()) return null
    return (part ? picture.resize({ width: part.wide }) : picture).toPNG()
  })
  ipc.handle('desktop:about', about, () => about)
}
