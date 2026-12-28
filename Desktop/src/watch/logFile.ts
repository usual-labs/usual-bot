import { appendFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { diagnosticsKept } from '../../../Web/shared/desktop.js'
import { lineText, safeWords, type WatchFields, type WatchLine } from '../../../Web/src/model/watch/watch.js'

/**
 * The log on disk while Settings › General records diagnostics: a file for each launch, one short
 * line for each thing that happened (Web/src/model/watch/watch.ts has the lines' rules). The main
 * process, the server and every window write to the same file, so one timeline tells the whole story.
 */
const suffix = '.log'

/** Local time, to the millisecond: a person compares it with the clock on the wall. */
export function stamp(at: number): string {
  const date = new Date(at)
  const two = (value: number) => String(value).padStart(2, '0')
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
  return `${day}T${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}.${String(date.getMilliseconds()).padStart(3, '0')}`
}

/** `2026-12-27T12-45-01-123.log`: names sort by time, and a colon isn't allowed in one everywhere. */
export const fileName = (at: number) => `${stamp(at).replace(/[:.]/g, '-')}${suffix}`

export interface KeptFile {
  name: string
  bytes: number
  /** When it was last written. */
  at: number
}

/** The logs in `folder`, oldest first; nothing else that's there. */
export function logFiles(folder: string): KeptFile[] {
  try {
    return readdirSync(folder)
      .filter((name) => /^\d{4}-\d\d-\d\dT[\d-]+\.log$/.test(name))
      .sort()
      .map((name) => {
        const { size, mtimeMs } = statSync(join(folder, name))
        return { name, bytes: size, at: mtimeMs }
      })
  } catch {
    return []
  }
}

/** The files to delete: those not written for the days kept, then the oldest until the rest fit. */
export function tooOld(files: readonly KeptFile[], now: number, limits = diagnosticsKept): string[] {
  const oldest = now - limits.days * 86_400_000
  const recent = files.filter((file) => file.at >= oldest)
  let bytes = recent.reduce((sum, file) => sum + file.bytes, 0)
  const first = recent.findIndex((file) => {
    if (bytes <= limits.bytes) return true
    bytes -= file.bytes
    return false
  })
  const kept = new Set(first < 0 ? [] : recent.slice(first).map((file) => file.name))
  return files.map((file) => file.name).filter((name) => !kept.has(name))
}

/** Lines that must be on disk even if the app dies right after. */
const urgent = /^(problem\.|crash\.|window\.frozen|graphics\.|server\.exit|app\.quit|trial\.)/

/** How many of the newest lines a crash report takes along. */
const recentCount = 150

export class LogFile {
  readonly path: string
  private waiting: string[] = []
  private timer: ReturnType<typeof setTimeout> | null = null
  private broken = false
  /** The newest lines, recorded or not, for a crash report. */
  readonly recent: string[] = []

  constructor(
    readonly folder: string,
    started = Date.now(),
    /** Whether lines go to disk. Off, it still knows the newest few. */
    private isOn = true
  ) {
    this.path = join(folder, fileName(started))
    this.prune(started)
  }

  private prune(now: number) {
    for (const name of tooOld(logFiles(this.folder), now)) rmSync(join(this.folder, name), { force: true })
  }

  get records() {
    return this.isOn
  }

  set records(on: boolean) {
    // What waits was allowed when it was written.
    if (!on) this.flush()
    this.isOn = on
  }

  add(line: WatchLine) {
    const words = `${stamp(line.at)} ${lineText(line)}\n`
    this.recent.push(words)
    if (this.recent.length > recentCount) this.recent.shift()
    if (this.broken || !this.isOn) return
    this.waiting.push(words)
    if (urgent.test(line.event)) this.flush()
    else this.timer ??= setTimeout(() => this.flush(), 500)
  }

  flush() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.waiting.length === 0) return
    const text = this.waiting.join('')
    this.waiting = []
    try {
      mkdirSync(this.folder, { recursive: true })
      appendFileSync(this.path, text)
    } catch {
      // No log is worth less than no app.
      this.broken = true
    }
  }

  /** Deletes every log, this launch's too: it starts again with the next line. */
  deleteAll() {
    this.waiting = []
    for (const { name } of logFiles(this.folder)) rmSync(join(this.folder, name), { force: true })
  }
}

const eventName = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/

/**
 * Lines from a page, checked: a page may be another server's (View ▸ Load Screens From), so it
 * can't write anything but short values under a plain name. `window` says which window, for all but
 * the main one.
 */
export function pageLines(raw: unknown, window: string | null): WatchLine[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, 1000).flatMap((entry: unknown) => {
    const { at, event, fields } = (entry ?? {}) as Partial<WatchLine>
    if (typeof at !== 'number' || !Number.isFinite(at) || typeof event !== 'string' || !eventName.test(event) || event.length > 60) return []
    const checked: WatchFields = {}
    for (const [key, value] of Object.entries(fields && typeof fields === 'object' ? fields : {}).slice(0, 40)) {
      if (!/^[\w.-]{1,60}$/.test(key)) continue
      if (typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) checked[key] = value
    }
    if (window !== null) checked.window = window
    return [{ at, event, fields: checked }]
  })
}

/** What a program printed, a line each, without what could be private in it. */
export function printed(text: string): string[] {
  return text
    .split('\n')
    .map((line) => safeWords(line.trim()))
    .filter((line) => line !== '')
}
