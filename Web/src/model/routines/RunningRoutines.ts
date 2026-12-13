/**
 * Port of HermesKit/Routines/RunningRoutines.swift.
 *
 * Which Bots have a routine running, so the sidebar shows them working. A run lives in its own
 * session, which no chat attaches to, so its events reach no one: this reads `live_execution` from
 * every profile's jobs (`/api/cron/jobs?profile=all`), which Hermes fills while a run holds its
 * claim. `cron.changed` only follows the gateway's launch profile, so the list is also read with
 * the roster: every minute, and more often while something runs, to see it end.
 */
import { isObject, str } from '@/model/routines/routine'

export class RunningRoutines {
  static readonly idleIntervalMs = 60_000
  static readonly busyIntervalMs = 15_000

  /** Profiles with a run in progress. */
  profiles = new Set<string>()

  private lastRead: number | null = null
  private reading = false
  private generation = 0

  constructor(
    private readonly fetch: () => Promise<unknown>,
    /** Told the profiles whenever they change: `GatewayModel.setRunningRoutines`. */
    private readonly report: (profiles: Set<string>) => void,
    private readonly now: () => number = Date.now
  ) {}

  /** Reads the jobs when the last read is old enough; called with each roster read. */
  readIfDue() {
    const interval = this.profiles.size === 0 ? RunningRoutines.idleIntervalMs : RunningRoutines.busyIntervalMs
    if (this.lastRead !== null && this.now() - this.lastRead < interval) return
    this.read()
  }

  /** Reads the jobs now, unless a read is already under way. */
  read() {
    if (this.reading) return
    this.reading = true
    this.lastRead = this.now()
    const generation = this.generation
    this.fetch().then(
      (jobs) => {
        if (this.generation !== generation) return
        this.reading = false
        this.adopt(jobs)
      },
      () => {
        // A failed read keeps what was known; the next one corrects it.
        if (this.generation === generation) this.reading = false
      }
    )
  }

  adopt(jobs: unknown) {
    if (!Array.isArray(jobs)) return
    const running = new Set(jobs.filter((job) => isObject(job) && isObject(job.live_execution)).flatMap((job) => str((job as Record<string, unknown>).profile) ?? []))
    if (running.size === this.profiles.size && [...running].every((profile) => this.profiles.has(profile))) return
    this.profiles = running
    this.report(running)
  }

  /** Forgets everything: signed out, or switched to another gateway. */
  clear() {
    this.generation++
    this.reading = false
    this.lastRead = null
    if (this.profiles.size === 0) return
    this.profiles = new Set()
    this.report(this.profiles)
  }
}
