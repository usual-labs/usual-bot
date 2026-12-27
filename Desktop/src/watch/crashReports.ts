import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type DesktopAbout, type DesktopCrash, diagnosticsKept } from '../../../Web/shared/desktop.js'

/**
 * Port of HermesKit/Diagnostics/CrashReportStore.swift: a report on this Mac for each crash, offered
 * once in the sidebar, then in Settings, and never sent. Chromium says when a page crashed; that the
 * app itself did shows at the next launch: the last run never said it quit, and left a dump.
 *
 * A report has the log's newest lines, which name nothing private, and not Chromium's dump: a dump
 * holds the memory, messages and all.
 */
export interface CrashReport {
  kind: 'Usual Bot crash report'
  crashedAt: string
  what: DesktopCrash['what']
  /** Chromium's own words: `crashed`, `oom`. */
  reason: string | null
  code: number | null
  app: DesktopAbout
  lines: string[]
}

interface Run {
  state: 'running' | 'quit'
  started: number
  /** Dumps up to here are another crash's, already reported. */
  seen: number
}

const isCrash = (reason: string) => ['crashed', 'oom', 'abnormal-exit', 'integrity-failure'].includes(reason)

/** Whether a page that crashed is opened again: not one that keeps crashing. */
export function comesBack(crashes: number[], now: number): boolean {
  return crashes.filter((at) => now - at < 60_000).length < 3
}

/** "Usual Bot crash report 2026-12-24 10.41.json", in local time. */
export function shareName(at: number): string {
  const date = new Date(at)
  const two = (value: number) => String(value).padStart(2, '0')
  return `Usual Bot crash report ${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}.${two(date.getMinutes())}.json`
}

export class CrashReports {
  constructor(
    private readonly options: {
      folder: string
      /** Chromium's folder of dumps. */
      dumps: string
      about: DesktopAbout
      /** The newest lines of this run's log. */
      lines: () => readonly string[]
      /** The newest lines of the last run's, while it was recorded. */
      linesBefore: () => readonly string[]
      keeps: () => boolean
      changed: () => void
      now?: () => number
    }
  ) {}

  private get now() {
    return (this.options.now ?? Date.now)()
  }

  /** At launch: what the last run left, then this run's start. */
  launch() {
    const before = this.read<Run>('run')
    const crashed = before?.state === 'running' ? this.newestDump(Math.max(before.started, before.seen)) : null
    if (crashed !== null) this.keep('app', crashed, null, null, this.options.linesBefore())
    this.prune()
    this.write('run', { state: 'running', started: this.now, seen: this.now } satisfies Run)
  }

  quit() {
    this.write('run', { state: 'quit', started: this.now, seen: this.now } satisfies Run)
  }

  pageCrashed(reason: string, code: number) {
    if (!isCrash(reason)) return
    const run = this.read<Run>('run')
    // Its dump may still be being written.
    this.write('run', { state: 'running', started: run?.started ?? this.now, seen: this.now + 5_000 } satisfies Run)
    this.keep('page', this.now, reason, code, this.options.lines())
    this.prune()
    this.options.changed()
  }

  private keep(what: DesktopCrash['what'], at: number, reason: string | null, code: number | null, lines: readonly string[]) {
    if (!this.options.keeps()) return
    const report: CrashReport = { kind: 'Usual Bot crash report', crashedAt: new Date(at).toISOString(), what, reason, code, app: this.options.about, lines: lines.map((line) => line.trimEnd()) }
    this.write(`crash-${Math.round(at)}`, report)
  }

  /** Newest first. A file that isn't a report is left out. */
  list(): DesktopCrash[] {
    return this.names()
      .flatMap((id): DesktopCrash[] => {
        const report = this.read<CrashReport>(id)
        const at = Date.parse(report?.crashedAt ?? '')
        return report?.kind === 'Usual Bot crash report' && Number.isFinite(at) ? [{ id, at, what: report.what === 'page' ? 'page' : 'app' }] : []
      })
      .sort((one, other) => other.at - one.at)
  }

  /** The newest one not offered yet, while reports are kept. */
  offer(): DesktopCrash | null {
    if (!this.options.keeps()) return null
    const offered = this.read<string[]>('offered') ?? []
    return this.list().find((crash) => !offered.includes(crash.id)) ?? null
  }

  /** One offer covers every crash there is. */
  markOffered() {
    this.write(
      'offered',
      this.list().map((crash) => crash.id)
    )
    this.options.changed()
  }

  /** The report's file and what to call it, for Share. */
  file(id: unknown): { name: string; data: Buffer } | null {
    const crash = this.list().find((candidate) => candidate.id === id)
    return crash ? { name: shareName(crash.at), data: readFileSync(join(this.options.folder, `${crash.id}.json`)) } : null
  }

  deleteAll() {
    for (const id of this.names()) rmSync(join(this.options.folder, `${id}.json`), { force: true })
    for (const dump of this.dumpFiles()) rmSync(dump.path, { force: true })
    this.options.changed()
  }

  /** Too old or too many. Chromium's dumps go by the same days: nothing reads them, and they hold memory. */
  private prune() {
    const oldest = this.now - diagnosticsKept.crashDays * 86_400_000
    for (const [index, crash] of this.list().entries()) if (index >= diagnosticsKept.crashes || crash.at < oldest) rmSync(join(this.options.folder, `${crash.id}.json`), { force: true })
    for (const dump of this.dumpFiles()) if (dump.at < oldest) rmSync(dump.path, { force: true })
  }

  private names(): string[] {
    try {
      return readdirSync(this.options.folder)
        .filter((name) => /^crash-\d+\.json$/.test(name))
        .map((name) => name.slice(0, -'.json'.length))
    } catch {
      return []
    }
  }

  private dumpFiles(): Array<{ path: string; at: number }> {
    return ['new', 'pending', 'completed'].flatMap((folder) => {
      try {
        const whole = join(this.options.dumps, folder)
        return readdirSync(whole)
          .filter((name) => name.endsWith('.dmp'))
          .map((name) => ({ path: join(whole, name), at: statSync(join(whole, name)).mtimeMs }))
      } catch {
        return []
      }
    })
  }

  private newestDump(after: number): number | null {
    const times = this.dumpFiles().map((dump) => dump.at).filter((at) => at > after)
    return times.length > 0 ? Math.max(...times) : null
  }

  private read<T>(name: string): T | null {
    try {
      return JSON.parse(readFileSync(join(this.options.folder, `${name}.json`), 'utf8')) as T
    } catch {
      return null
    }
  }

  private write(name: string, value: unknown) {
    try {
      mkdirSync(this.options.folder, { recursive: true })
      writeFileSync(join(this.options.folder, `${name}.json`), JSON.stringify(value, null, 2), { mode: 0o600 })
    } catch {
      // A report that can't be kept is no reason to stop.
    }
  }
}
