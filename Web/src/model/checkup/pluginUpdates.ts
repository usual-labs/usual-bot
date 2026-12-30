/**
 * Other plugins' updates, for Settings › Gateway. Hermes 1.0's read-only `plugins.manage check` in every
 * Bot, and each update the user says yes to. The Usual Bot plugin has its own row, so it isn't listed here.
 * Hidden when Hermes has no `check` (0.23.x answers 4017 "unknown plugins action").
 */
import { askForRestart } from '@/model/checkup/botRestart'
import { describeError, errorWords } from '@/gateway/errors'
import type { RPC } from '@/gateway/rpc'
import { Observable } from '@/model/observable'
import { UsualPlugin } from '@/model/plugin'

/**
 * One installed plugin's read-only update check: a row of `check_results`. `current` and `latest`
 * are versions, or git commits for a plugin installed from a repository.
 */
export interface PluginCheck {
  name: string
  /** How it was installed (`class`): `git`, `catalog`, `manual`, `pip` and so on. */
  kind: string
  current: string | null
  latest: string | null
  /** `null` when Hermes couldn't tell. */
  updateAvailable: boolean | null
  /** Why Hermes won't update it until someone looks, such as an update address that changed. */
  needsFixing: string | null
  reason: string
}

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)

/** The rows of a `check` answer. Throws when it has no `check_results`: a Hermes without the action may answer something else. */
export function pluginChecks(result: unknown): PluginCheck[] {
  const rows = (result as { check_results?: unknown } | null)?.check_results
  if (!Array.isArray(rows)) throw new Error(errorWords.invalidResponse)
  return rows.flatMap((row: Record<string, unknown>) =>
    typeof row?.name === 'string'
      ? [
          {
            name: row.name,
            kind: typeof row.class === 'string' ? row.class : '',
            current: typeof row.current === 'string' ? row.current : null,
            latest: typeof row.latest === 'string' ? row.latest : null,
            updateAvailable: typeof row.update_available === 'boolean' ? row.update_available : null,
            needsFixing: text(row.needs_fixing),
            reason: typeof row.reason === 'string' ? row.reason : ''
          }
        ]
      : []
  )
}

/** "1.2.0", or a commit's first seven characters. */
export function shortVersion(version: string | null): string | null {
  const value = version?.trim()
  if (!value) return null
  return /^[0-9a-f]{40}$/i.test(value) ? value.slice(0, 7) : value
}

/** A plugin with an update, or one Hermes won't update until it's fixed, in one Bot. */
export interface PluginUpdateRow {
  /** `profile/name`. */
  id: string
  /** The Hermes profile it's installed in. */
  profile: string
  check: PluginCheck
}

export const needsFixing = (row: PluginUpdateRow) => row.check.needsFixing !== null

/** What updating one plugin has got to. */
export type PluginUpdateProgress =
  | { kind: 'updating' }
  /** Updated; `restart` when Hermes says it needs one before the new code runs. */
  | { kind: 'done'; restart: boolean }
  /** Nothing changed: the update asks for more access, or Hermes's scan flagged it, and someone should look first. */
  | { kind: 'needsReview'; message: string }
  | { kind: 'failed'; message: string }

/** Plugins not to list: the app's own, and the two it replaced, which updating it removes. */
const ownPlugins = new Set<string>([UsualPlugin.name, ...UsualPlugin.replaced])

/** What's worth listing from one Bot's `check`, in Hermes's order. */
export function offeredUpdates(checks: PluginCheck[], profile: string): PluginUpdateRow[] {
  return checks
    .filter((check) => !ownPlugins.has(check.name) && (check.updateAvailable === true || check.needsFixing !== null))
    .map((check) => ({ id: `${profile}/${check.name}`, profile, check }))
}

/** What an `update` answer means. */
export function updateOutcome(result: unknown): PluginUpdateProgress {
  const value = result && typeof result === 'object' ? (result as Record<string, unknown>) : {}
  if (value.consent_required === true) return { kind: 'needsReview', message: 'This update asks for more access. Nothing changed.' }
  if (value.scan_blocked === true) return { kind: 'needsReview', message: 'Hermes’s safety scan flagged this update. Nothing changed.' }
  if (value.ok === false) return { kind: 'failed', message: text(value.error) ?? 'Hermes didn’t update it.' }
  return { kind: 'done', restart: value.restart_required === true }
}

/** What Ask Hermes opens with for a plugin Hermes won't update, or whose update needs a look: Hermes's own words, and whose plugin it is. */
export function pluginFixRequest(row: PluginUpdateRow, bot: string, problem: string | null = null): string {
  const reason = (row.check.needsFixing ?? problem ?? row.check.reason).trim()
  const parts = [`Hermes won't update the ${row.check.name} plugin in ${bot} (Hermes profile \`${row.profile}\`).`]
  if (reason) parts.push(`It says: ${reason}`)
  parts.push('Find out what’s wrong and whether the update is safe. Tell me what you found, and ask me before you update it.', askForRestart)
  return parts.join('\n\n')
}

export class PluginUpdates extends Observable {
  /** Plugins with an update or something to fix, the main Bot's first. */
  rows: PluginUpdateRow[] = []
  progress = new Map<string, PluginUpdateProgress>()
  /** Update All is going through the list. */
  isUpdatingAll = false
  isDemo = false
  /** The demo's update takes this long, so its progress shows. */
  demoDelayMs = 2000

  constructor(private readonly rpc: () => RPC | null) {
    super()
  }

  /** Rows with an update that hasn't run yet. */
  get waiting(): PluginUpdateRow[] {
    return this.rows.filter((row) => !needsFixing(row) && !this.progress.has(row.id))
  }

  /** An update that finished wants Hermes restarted before its new code runs. */
  get needsRestart(): boolean {
    return [...this.progress.values()].some((step) => step.kind === 'done' && step.restart)
  }

  get isRunning(): boolean {
    return this.isUpdatingAll || [...this.progress.values()].some((step) => step.kind === 'updating')
  }

  /** Checks every Bot. A Hermes without `check` answers the first with an error, and the list stays empty; a Bot that fails after that is left out. */
  async refresh(profiles: string[]) {
    if (this.isDemo) return
    const rpc = this.rpc()
    if (!rpc) return
    const found: PluginUpdateRow[] = []
    for (const [index, profile] of profiles.entries()) {
      try {
        // Hermes asks each plugin's source, so this can take a while.
        const result = await rpc.request<unknown>('plugins.manage', { action: 'check', profile }, 120_000)
        found.push(...offeredUpdates(pluginChecks(result), profile))
      } catch {
        // Nor are the rest asked on a link that's gone.
        if (index === 0 || this.rpc() !== rpc) break
      }
    }
    if (this.rpc() !== rpc) return
    this.rows = found
    // What ran keeps its outcome; anything else checked again starts fresh.
    this.progress = new Map([...this.progress].filter(([id]) => found.some((row) => row.id === id)))
    this.changed()
  }

  /** Hermes restarted, so updated plugins' new code runs. */
  restarted() {
    for (const [id, step] of this.progress) if (step.kind === 'done' && step.restart) this.progress.set(id, { kind: 'done', restart: false })
    this.changed()
  }

  /** Updates one plugin with Hermes's own updater. An update that asks for more access, or that Hermes's scan flags, changes nothing and says so. */
  async update(row: PluginUpdateRow) {
    if (this.progress.get(row.id)?.kind === 'updating' || needsFixing(row)) return
    this.set(row.id, { kind: 'updating' })
    if (this.isDemo) {
      await new Promise((resolve) => setTimeout(resolve, this.demoDelayMs))
      return this.set(row.id, { kind: 'done', restart: false })
    }
    const rpc = this.rpc()
    if (!rpc) return this.set(row.id, { kind: 'failed', message: errorWords.notConnected })
    try {
      const result = await rpc.request<unknown>('plugins.manage', { action: 'update', name: row.check.name, profile: row.profile }, 300_000)
      this.set(row.id, updateOutcome(result))
    } catch (error) {
      this.set(row.id, { kind: 'failed', message: describeError(error) })
    }
  }

  /** Updates each listed plugin in turn. Not Hermes's `update_all`: that would update the Usual Bot plugin too, and can't say how each is getting on. */
  async updateAll() {
    if (this.isUpdatingAll) return
    this.isUpdatingAll = true
    this.changed()
    try {
      for (const row of this.waiting) await this.update(row)
    } finally {
      this.isUpdatingAll = false
      this.changed()
    }
  }

  /** One plugin with an update in the demo's Forge. Nothing is contacted. */
  showDemo() {
    this.isDemo = true
    this.rows = [
      {
        id: 'forge/github-review',
        profile: 'forge',
        check: { name: 'github-review', kind: 'git', current: '1.4.0', latest: '1.5.2', updateAvailable: true, needsFixing: null, reason: '' }
      }
    ]
    this.changed()
  }

  private set(id: string, step: PluginUpdateProgress) {
    this.progress = new Map(this.progress).set(id, step)
    this.changed()
  }
}
