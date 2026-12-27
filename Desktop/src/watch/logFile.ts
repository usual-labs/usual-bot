import { appendFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { lineText, safeWords, type WatchFields, type WatchLine } from '../../../Web/src/model/watch/watch.js'

/**
 * The trials' log on disk: a file for each launch, one short line for each thing that happened
 * (Web/src/model/watch/watch.ts has the lines' rules). The main process, the server and every
 * window write to the same file, so one timeline tells the whole story.
 */
const kept = 30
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

/** The files to delete so that `kept` stay, oldest first. */
export function tooOld(names: readonly string[], keep = kept): string[] {
  const logs = names.filter((name) => /^\d{4}-\d\d-\d\dT[\d-]+\.log$/.test(name)).sort()
  return logs.slice(0, Math.max(0, logs.length - keep))
}

/** Lines that must be on disk even if the app dies right after. */
const urgent = /^(problem\.|crash\.|server\.exit|app\.quit|trial\.)/

export class LogFile {
  readonly path: string
  private waiting: string[] = []
  private timer: ReturnType<typeof setTimeout> | null = null
  private broken = false

  constructor(
    readonly folder: string,
    started = Date.now()
  ) {
    this.path = join(folder, fileName(started))
    try {
      mkdirSync(folder, { recursive: true })
      for (const name of tooOld(readdirSync(folder), kept - 1)) rmSync(join(folder, name), { force: true })
    } catch {
      // No log is worth less than no app.
      this.broken = true
    }
  }

  add(line: WatchLine) {
    if (this.broken) return
    this.waiting.push(`${stamp(line.at)} ${lineText(line)}\n`)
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
      appendFileSync(this.path, text)
    } catch {
      this.broken = true
    }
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
