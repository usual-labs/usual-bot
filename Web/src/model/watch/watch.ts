/**
 * What the Electron and iPhone trials write down while they run (Desktop/, Mobile/): one short line
 * for each thing that happened, with its timings, for a file on the device. In a browser nobody
 * listens, and a line costs nothing.
 *
 * A line says what happened, never what was said: event names, durations, counts and the app's own
 * words. Failures go through `safeWords`, which takes out addresses, names of files and quoted text.
 */
export type WatchValue = number | string | boolean | null | undefined
export type WatchFields = Record<string, WatchValue>
export interface WatchLine {
  at: number
  event: string
  fields: WatchFields
}

type Listener = (line: WatchLine) => void
const listeners = new Set<Listener>()

/** `event` is dotted lowercase words (`chat.shown`). A field that's `null` or `undefined` is left out. */
export function watch(event: string, fields: WatchFields = {}, at = Date.now()) {
  if (listeners.size === 0) return
  const line = { at, event, fields }
  for (const listener of [...listeners]) listener(line)
}

export const isWatched = () => listeners.size > 0

export function onWatch(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Milliseconds since it was called, as a whole number. */
export function stopwatch(clock: () => number = Date.now): () => number {
  const start = clock()
  return () => Math.round(clock() - start)
}

/** `chat.shown ms=120 kind=long`; words with spaces go in quotes. */
export function lineText({ event, fields }: Pick<WatchLine, 'event' | 'fields'>): string {
  const parts = Object.entries(fields).flatMap(([key, value]) => {
    if (value === null || value === undefined) return []
    if (typeof value === 'number') return [`${key}=${Number.isInteger(value) ? value : value.toFixed(1)}`]
    if (typeof value === 'boolean') return [`${key}=${value ? 1 : 0}`]
    const text = value.replace(/[\r\n"]+/g, ' ').trim().slice(0, 200)
    return [`${key}=${/^[A-Za-z0-9._:/+-]+$/.test(text) ? text : `"${text}"`}`]
  })
  return [event, ...parts].join(' ')
}

/** A failure's words without what could be private in them. */
export function safeWords(problem: unknown): string {
  const words = problem instanceof Error ? `${problem.name}: ${problem.message}` : String(problem)
  return words
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<address>')
    .replace(/[^\s@"']+@[^\s@"']+\.\w+/g, '<email>')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '<address>')
    .replace(/“[^”]*”|"[^"]*"|‘[^’]*’|'[^']*'/g, '<quoted>')
    .replace(/(?:~|\B)\/[^\s:,)]+/g, '<path>')
    .replace(/\b(?=[\w-]*[a-z])[\w-]+(?:\.[\w-]+)+\b/gi, (host) => (/^[A-Z]\w*(?:\.[A-Za-z]\w*)*$/.test(host) || /\.(?:js|ts|tsx|swift)$/.test(host) ? host : '<address>'))
    .replace(/\b[A-Za-z0-9_-]{25,}\b/g, '<id>')
    .slice(0, 200)
}

/** Counts something that happens too often for a line each, and writes one line every `everyMs` that had any. */
export class Tally {
  private counts: Record<string, number> = {}
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly event: string,
    private readonly everyMs = 10_000
  ) {}

  add(key: string, amount = 1) {
    if (!isWatched()) return
    this.counts[key] = (this.counts[key] ?? 0) + amount
    this.timer ??= setTimeout(() => this.flush(), this.everyMs)
  }

  /** Keeps the largest rather than the sum. */
  most(key: string, amount: number) {
    if (!isWatched()) return
    this.counts[key] = Math.max(this.counts[key] ?? 0, amount)
    this.timer ??= setTimeout(() => this.flush(), this.everyMs)
  }

  flush() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (Object.keys(this.counts).length > 0) watch(this.event, this.counts)
    this.counts = {}
  }
}
