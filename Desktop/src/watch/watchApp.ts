import { execFile } from 'node:child_process'
import { app, BrowserWindow, crashReporter, powerMonitor } from 'electron'
import { onWatch, safeWords, stopwatch, watch } from '../../../Web/src/model/watch/watch.js'
import type { Graphics } from '../graphics.js'
import { Freeze } from './freezes.js'
import { LogFile } from './logFile.js'
import { batteryOf, lowPowerOf, sampleFields } from './samples.js'

/**
 * What the main process writes to the log: starting up, the windows, the Mac's power, crashes and
 * a sample of memory, processor and battery every ten seconds, and every two at first.
 */
const sampleMs = 10_000
/** Closer together at first, where one version is compared with another: a peak can last less than ten seconds. */
const firstSampleMs = 2_000
const firstMs = 180_000

/** Milliseconds since the app's process started, not since this file loaded. */
export const sinceLaunch = () => Math.round(performance.now())

/** Starts the log, before anything else can fail. `folder` is this kind of run's; `records` whether it goes to disk. */
export function startLog(folder: string, records: boolean): LogFile {
  // Dumps stay on this Mac: nothing is uploaded.
  crashReporter.start({ uploadToServer: false, compress: true })
  const log = new LogFile(folder, Date.now(), records)
  onWatch((line) => log.add(line))
  watch('app.launch', {
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    macos: process.getSystemVersion(),
    arch: process.arch,
    packaged: app.isPackaged,
    ms: sinceLaunch()
  })
  process.on('uncaughtException', (error) => {
    watch('problem.main', { words: safeWords(error) })
    console.error('[usual-bot-desktop]', error)
  })
  process.on('unhandledRejection', (reason) => {
    watch('problem.main_promise', { words: safeWords(reason) })
    console.error('[usual-bot-desktop]', reason)
  })
  app.on('render-process-gone', (_event, contents, details) => watch('crash.page', { reason: details.reason, code: details.exitCode, page: contents.id }))
  app.on('child-process-gone', (_event, details) => watch('crash.process', { type: details.type, service: details.name ?? null, reason: details.reason, code: details.exitCode }))
  let asked: (() => number) | null = null
  app.on('before-quit', () => {
    asked = stopwatch(() => performance.now())
    watch('app.quit_asked', { up_ms: sinceLaunch() })
  })
  // The last thing this process does, so how long Quit really took.
  process.on('exit', () => {
    watch('app.gone', { ms: asked?.() })
    log.flush()
  })
  app.on('will-quit', () => {
    watch('app.quit', { up_ms: sinceLaunch() })
    log.flush()
  })
  app.on('did-become-active', () => watch('app.active'))
  app.on('did-resign-active', () => watch('app.inactive'))
  return log
}

/** Every step of one window's life. `kind` says which window, never what's in it. */
export function watchWindow(window: BrowserWindow, kind: string) {
  const made = stopwatch(() => performance.now())
  const say = (event: string, fields = {}) => watch(`window.${event}`, { window: kind, ...fields })
  say('made', { at_ms: sinceLaunch() })
  window.once('ready-to-show', () => say('painted', { ms: made(), at_ms: sinceLaunch() }))
  for (const event of ['show', 'hide', 'focus', 'blur', 'minimize', 'restore', 'enter-full-screen', 'leave-full-screen', 'closed'] as const) {
    window.on(event as 'show', () => say(event.replaceAll('-', '_')))
  }
  const contents = window.webContents
  let freeze: Freeze | null = null
  window.on('unresponsive', () => {
    say('frozen')
    freeze ??= new Freeze(() => contents.mainFrame.collectJavaScriptCallStack(), say)
  })
  const over = () => {
    freeze?.end()
    freeze = null
  }
  window.on('responsive', () => {
    say('thawed')
    over()
  })
  contents.on('render-process-gone', over)
  window.on('closed', over)
  contents.on('did-finish-load', () => say('loaded', { ms: made() }))
  contents.on('did-fail-load', (_event, code, _description, _url, isMain) => isMain && say('load_failed', { code }))
}

/** Chromium starts its graphics again by itself (`graphics.ts`): this says how it came back, and remembers. */
export function watchGraphics(graphics: Graphics) {
  watch('graphics.start', { hardware: !graphics.isOff })
  app.on('child-process-gone', (_event, { type, reason }) => {
    if (type !== 'GPU' || reason === 'clean-exit') return
    if (graphics.crashed()) watch('graphics.off', { from: 'next_launch' })
    setTimeout(() => watch('graphics.back', { drawing: app.getGPUFeatureStatus().gpu_compositing }), 2_000)
  })
}

export function watchPower() {
  // Electron's types overload `on` by name, one at a time.
  for (const [event, name] of [
    ['suspend', 'sleep'],
    ['resume', 'wake'],
    ['lock-screen', 'locked'],
    ['unlock-screen', 'unlocked'],
    ['on-ac', 'charger_in'],
    ['on-battery', 'charger_out'],
    ['shutdown', 'shutdown']
  ] as const) {
    powerMonitor.on(event as 'suspend', () => watch(`mac.${name}`))
  }
  powerMonitor.on('thermal-state-change', (details) => watch('mac.heat', { heat: details.state }))
  powerMonitor.on('speed-limit-change', (details) => watch('mac.speed_limit', { percent: details.limit }))
}

const run = (args: string[]) =>
  new Promise<string>((resolve) => execFile('/usr/bin/pmset', args, { timeout: 3_000 }, (error, text) => resolve(error ? '' : text)))

/** A `sample` now and again as above while `isOn`, with what `footprints` says each process takes. Returns the way to stop. */
export function startSamples(isOn: () => boolean, footprints: (pids: number[]) => Promise<ReadonlyMap<number, number>>): () => void {
  let going = false
  const sample = async () => {
    // One slow answer from macOS mustn't pile up more.
    if (going) return
    going = true
    try {
      const metrics = app.getAppMetrics()
      const [batt, power, sizes] = await Promise.all([run(['-g', 'batt']), run(['-g']), footprints(metrics.map(({ pid }) => pid))])
      const windows = BrowserWindow.getAllWindows()
      const shown = windows.filter((window) => window.isVisible() && !window.isMinimized()).length
      watch(
        'sample',
        sampleFields(metrics, sizes, { ...batteryOf(batt), lowPower: lowPowerOf(power), heat: powerMonitor.getCurrentThermalState(), shown, focused: BrowserWindow.getFocusedWindow() !== null })
      )
    } finally {
      going = false
    }
  }
  let timer: ReturnType<typeof setTimeout>
  const next = () => {
    if (isOn()) void sample()
    timer = setTimeout(next, sinceLaunch() < firstMs ? firstSampleMs : sampleMs)
  }
  next()
  return () => clearTimeout(timer)
}
