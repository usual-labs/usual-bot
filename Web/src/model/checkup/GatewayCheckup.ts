/**
 * Port of HermesKit/Gateway/GatewayCheckup.swift and the checkup half of
 * HermesKit/Stores/AppModel+Checkup.swift: Settings › Gateway's checkup, for the gateway in use.
 *
 * The main Bot's model, whether a newer Hermes is out, and the two jobs the app does itself,
 * installing the usual-bot plugin and updating Hermes. On Hermes 1.0, also other plugins' updates
 * and the parts of each Bot's config Hermes ignores. A route the gateway doesn't have (an older
 * Hermes answers 404) hides its row rather than failing. Read again each time the link comes up,
 * so Settings' mark stays current, as the Mac does on every connect.
 */
import { askHermes } from '@/features/askHermes/askHermes'
import { describeError, errorWords } from '@/gateway/errors'
import { GatewayHTTPFailure } from '@/gateway/http'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { type ConfigIssue, ConfigProblems, configFixRequest } from '@/model/checkup/configProblems'
import {
  type HermesUpdateCheck,
  type HermesUpdateProgress,
  type MainModelInfo,
  isOffered,
  parseUpdateCheck,
  readProgress,
  type UpdateReceipt,
  updateCanCancel,
  updateIsRunning
} from '@/model/checkup/hermesUpdate'
import { pluginFixRequest, type PluginUpdateRow, PluginUpdates } from '@/model/checkup/pluginUpdates'
import { installUsualPlugin } from '@/model/checkup/usualPluginInstall'

/** What installing or updating the plugin has got to. */
export type PluginProgress =
  | { kind: 'installing' }
  /** Hermes asked for a restart before the plugin runs, and the app restarted it. */
  | { kind: 'restarting' }
  /** Installed, but this Hermes can't be restarted from here. */
  | { kind: 'needsRestart' }
  | { kind: 'done' }
  | { kind: 'failed'; message: string }

export const pluginIsRunning = (progress: PluginProgress | null) => progress?.kind === 'installing' || progress?.kind === 'restarting'

/**
 * Something missing on the gateway, with one thing to do about it: Settings › Gateway's "Worth
 * doing" and You're In. The Mac's "iPhone can't connect" (a loopback gateway) isn't one here: our
 * server dials the gateway, so every browser reaches it however it's bound.
 */
export type WorthDoing =
  /** The usual-bot plugin is missing, or older than this build's. */
  | { kind: 'notifications'; isUpdate: boolean }
  | { kind: 'hermesUpdate'; version: string | null; current: string | null }
  | { kind: 'configProblems'; count: number }
  | { kind: 'pluginUpdates'; count: number }

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** `work`, or a failure once `ms` passes: a slow gateway shouldn't hold the checkup forever. */
function within<T>(ms: number, work: Promise<T>): Promise<T> {
  return Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(errorWords.timedOut)), ms))])
}

export class GatewayCheckup extends Observable {
  /** Whether the checkup has read the gateway since it connected. */
  hasChecked = false
  /** `null` until read, or when this Hermes doesn't say. */
  mainModel: MainModelInfo | null = null
  /** `null` until read, or when this Hermes has no update check. */
  update: HermesUpdateCheck | null = null
  updateProgress: HermesUpdateProgress | null = null
  pluginProgress: PluginProgress | null = null
  /** Other plugins' updates, on a Hermes with `plugins.manage check`. */
  readonly plugins: PluginUpdates
  /** The parts of each Bot's config Hermes ignores, on a Hermes with `/api/config/issues`. */
  readonly config: ConfigProblems
  /** Between reads while waiting on Hermes. Tests make it short. */
  pollMs = 2000
  readonly isDemo: boolean
  /** The demo's gateway has no plugin until its Install runs. */
  demoNeedsPlugin = false

  private actionId: string | null = null
  /** Moves when an update run stops being followed (cancelled, or another started). */
  private updateRun = 0
  private slowReadAt = 0
  private seenConnection = -1

  constructor(readonly model: GatewayModel) {
    super()
    this.isDemo = model.isDemo
    this.plugins = new PluginUpdates(() => model.onlineLink)
    this.config = new ConfigProblems(() => (model.onlineLink ? model.http : null))
    this.plugins.subscribe(() => this.changed())
    this.config.subscribe(() => this.changed())
    model.plugin.subscribe(() => this.changed())
    if (this.isDemo) this.showDemo()
    // Each time the link comes up: Settings' mark, and the version an update changed.
    model.subscribe(() => this.linkChanged())
    this.linkChanged()
  }

  get isOnline(): boolean {
    return this.model.linkState.isOnline
  }

  /** The usual-bot plugin is missing or older than this build's. */
  get needsPlugin(): boolean {
    if (this.isDemo) return this.demoNeedsPlugin
    return this.model.plugin.phase === 'notInstalled' || this.model.plugin.needsUpdate
  }

  /** What's missing on the gateway, most useful first. Empty while offline. A row stays while its job runs or just finished, so its outcome shows. */
  get worthDoing(): WorthDoing[] {
    if (!this.isOnline) return []
    const rows: WorthDoing[] = []
    if (this.needsPlugin || this.pluginProgress) rows.push({ kind: 'notifications', isUpdate: !this.isDemo && this.model.plugin.needsUpdate })
    if (this.update && (isOffered(this.update) || this.updateProgress)) {
      rows.push({ kind: 'hermesUpdate', version: this.update.sourceVersion, current: this.update.currentVersion })
    } else if (this.updateProgress) {
      rows.push({ kind: 'hermesUpdate', version: null, current: null })
    }
    if (this.config.count > 0) rows.push({ kind: 'configProblems', count: this.config.count })
    // Stays while its updates run or just ran, so how they went shows.
    if (this.plugins.rows.length) rows.push({ kind: 'pluginUpdates', count: this.plugins.rows.length })
    return rows
  }

  /** How many rows still want something done, for the mark on Settings › Gateway. */
  get worthDoingCount(): number {
    return this.worthDoing.filter((row) => {
      switch (row.kind) {
        case 'notifications':
          return this.needsPlugin && !pluginIsRunning(this.pluginProgress)
        case 'hermesUpdate':
          return this.update !== null && isOffered(this.update) && this.updateProgress === null
        case 'configProblems':
          return true
        case 'pluginUpdates':
          return this.plugins.rows.some((item) => !this.plugins.progress.has(item.id))
      }
    }).length
  }

  /** A Bot's name from its Hermes profile: "Main Bot" for `default` when the roster hasn't got it, and the profile itself for one it doesn't know. */
  botName(profile: string): string {
    const bot = [...this.model.contacts, ...this.model.hiddenBots].find((contact: Contact) => contact.kind === 'agent' && profileOf(contact) === profile)
    return bot?.name ?? (profile === 'default' ? 'Main Bot' : profile)
  }

  /** Opens Ask Hermes on fixing one config problem. Nothing goes until the user sends it. */
  askToFix(issue: ConfigIssue, profile: string) {
    askHermes({ message: configFixRequest(issue, this.botName(profile), profile) })
  }

  /** Opens Ask Hermes on a plugin Hermes won't update, with Hermes's reason, or what its update said. */
  askToFixPlugin(row: PluginUpdateRow, problem: string | null = null) {
    askHermes({ message: pluginFixRequest(row, this.botName(row.profile), problem) })
  }

  // MARK: - Reading

  /** Reads the model and the update check. Parts the gateway doesn't answer stay hidden. `fresh` skips Hermes's day-long cache of its upstream look. */
  async refresh(fresh = false) {
    if (this.isDemo) {
      this.hasChecked = true
      return this.changed()
    }
    const http = this.model.http
    if (!http || !this.model.onlineLink) return
    const [model, check] = await Promise.all([
      within(15_000, http<{ model?: unknown; provider?: unknown }>('/api/model/info?profile=default')).then(
        (info) => ({ model: typeof info?.model === 'string' ? info.model : null, provider: typeof info?.provider === 'string' ? info.provider : null }),
        () => null
      ),
      within(30_000, http<unknown>(`/api/hermes/update/check${fresh ? '?force=true' : ''}`)).then(parseUpdateCheck, () => null)
    ])
    this.mainModel = model
    if (!updateIsRunning(this.updateProgress)) this.update = check
    this.hasChecked = true
    this.changed()
    this.refreshSlowParts()
  }

  /** Plugin updates and config problems, without holding up the rest. At most hourly unless `force`d. Not while plugins update: their rows would go from under them. */
  refreshSlowParts(force = false) {
    if (this.isDemo || this.plugins.isRunning) return
    if (!force && Date.now() - this.slowReadAt < 3_600_000) return
    this.slowReadAt = Date.now()
    void (async () => {
      const profiles = await this.checkupProfiles()
      if (!profiles.length) return
      await this.config.refresh(profiles)
      await this.plugins.refresh(profiles)
    })()
  }

  /** Every Bot's profile, the main Bot's first: Hermes's own list, so Bots the roster hasn't loaded yet are there; the roster's when that fails. */
  async checkupProfiles(): Promise<string[]> {
    let names: string[] = []
    try {
      const list = await this.model.onlineLink?.request<{ profiles?: Array<{ name?: unknown }> }>('profiles.list', { include_sessions: false })
      names = (list?.profiles ?? []).flatMap((row) => (typeof row.name === 'string' ? [row.name] : []))
    } catch {
      // The roster's, below.
    }
    if (!names.length) names = [...this.model.contacts, ...this.model.hiddenBots].filter((contact) => contact.kind === 'agent').map(profileOf)
    return ['default', ...new Set(names.filter((name) => name !== 'default'))]
  }

  // MARK: - The plugin

  /** Installs (or updates) the plugin with Hermes's installer, restarts the gateway when Hermes says it must, and waits for it to come back. */
  async installThePlugin() {
    if (pluginIsRunning(this.pluginProgress)) return
    this.setPlugin({ kind: 'installing' })
    if (this.isDemo) return this.demoInstall()
    try {
      if (!(await installUsualPlugin(this.model))) return this.setPlugin({ kind: 'done' })
      this.setPlugin({ kind: 'restarting' })
      if (!(await this.restartGateway())) return this.setPlugin({ kind: 'needsRestart' })
      await this.waitForGateway()
      await this.gatewayCameBack()
      this.setPlugin({ kind: 'done' })
    } catch (error) {
      this.setPlugin({ kind: 'failed', message: describeError(error) })
    }
  }

  /** Restarts Hermes and waits for it to come back. False when this Hermes has no restart route. */
  async restartHermes(): Promise<boolean> {
    if (this.isDemo) {
      await sleep(this.pollMs)
      this.plugins.restarted()
      return true
    }
    if (!(await this.restartGateway())) return false
    await this.waitForGateway()
    await this.gatewayCameBack()
    return true
  }

  /** `POST /api/gateway/restart`, which runs `hermes gateway restart --interrupt`. False when this Hermes has no such route. */
  private async restartGateway(): Promise<boolean> {
    const http = this.model.http
    if (!http) throw new Error(errorWords.notConnected)
    try {
      await within(30_000, http('/api/gateway/restart', { method: 'POST' }))
    } catch (error) {
      if (error instanceof GatewayHTTPFailure && (error.status === 404 || error.status === 405)) return false
      throw error
    }
    this.plugins.restarted()
    return true
  }

  /** Until `/api/status` answers again after going quiet, or a while passes with it never going quiet (a restart quicker than a poll). */
  private async waitForGateway() {
    const http = this.model.http
    if (!http) return
    let wentQuiet = false
    let answered = 0
    for (let look = 0; look < 90; look++) {
      await sleep(this.pollMs)
      try {
        await within(5_000, http('/api/status'))
        answered += 1
        if (wentQuiet || answered >= 8) return
      } catch {
        wentQuiet = true
        answered = 0
      }
    }
  }

  /** The link comes back by itself after a restart; this reads what the restart changed. */
  private async gatewayCameBack() {
    if (this.model.http) await this.model.plugin.refresh(this.model.http)
    await this.model.loadDetails().catch(() => undefined)
  }

  // MARK: - Updating Hermes

  /** How many replies and routines an update would wait for, to say so before it starts. */
  async runningWork(): Promise<number | null> {
    if (this.isDemo) return 1
    const http = this.model.http
    if (!http) return null
    try {
      const work = await within(15_000, http<{ count?: unknown }>('/api/hermes/update/active-work'))
      return typeof work?.count === 'number' ? work.count : null
    } catch {
      return null
    }
  }

  /** Starts `hermes update` on the gateway and follows it to the end. The gateway restarts on the way, and the link reconnects as after any drop. */
  startUpdate() {
    if (updateIsRunning(this.updateProgress)) return
    this.setUpdate({ kind: 'starting' })
    const run = ++this.updateRun
    void (this.isDemo ? this.demoUpdate(run) : this.runUpdate(run))
  }

  /** Asks Hermes to stop the update. It refuses (409) once it has started changing files, and this keeps following it. */
  async cancelUpdate() {
    if (!updateCanCancel(this.updateProgress)) return
    if (!this.isDemo) {
      const http = this.model.http
      if (!http) return
      try {
        await within(30_000, http('/api/hermes/update/cancel', { method: 'POST', body: { action_id: this.actionId } }))
      } catch {
        // Too late (409), or a failure: the poll goes on, and Cancel stays for another try.
        return
      }
    }
    this.updateRun++
    this.setUpdate({ kind: 'cancelled' })
  }

  /** Clears a finished, cancelled or failed update's line. */
  dismissUpdateProgress() {
    if (updateIsRunning(this.updateProgress)) return
    this.setUpdate(null)
  }

  private async runUpdate(run: number) {
    const http = this.model.http
    if (!http) return this.setUpdate({ kind: 'failed', message: errorWords.notConnected })
    let started: { ok?: unknown; action_id?: unknown; message?: unknown }
    try {
      started = await within(60_000, http('/api/hermes/update', { method: 'POST' }))
    } catch (error) {
      return this.setUpdate({ kind: 'failed', message: describeError(error) })
    }
    const id = typeof started?.action_id === 'string' ? started.action_id : null
    if (started?.ok !== true || !id) {
      const message = typeof started?.message === 'string' && started.message.trim() ? started.message : 'Hermes didn’t start the update.'
      return this.setUpdate({ kind: 'failed', message })
    }
    this.actionId = id
    // About 40 minutes: Hermes may wait 30 for running work before it changes anything.
    for (let look = 0; look < 1200; look++) {
      await sleep(this.pollMs)
      if (run !== this.updateRun) return
      const progress = await this.poll(id)
      if (run !== this.updateRun) return
      this.setUpdate(progress)
      if (!updateIsRunning(progress)) return this.finished(progress)
    }
    this.setUpdate({ kind: 'failed', message: 'Hermes didn’t say whether it finished. Check again later.' })
  }

  private async poll(actionId: string): Promise<HermesUpdateProgress> {
    const http = this.model.http
    if (!http) return { kind: 'restarting' }
    try {
      const receipt = await within(10_000, http<{ summary?: UpdateReceipt }>('/api/hermes/update/receipt'))
      const work = await within(10_000, http<{ count?: unknown }>('/api/hermes/update/active-work')).catch(() => null)
      return readProgress(receipt?.summary, actionId, typeof work?.count === 'number' ? work.count : null)
    } catch (error) {
      // No receipt yet: the run hasn't written one. Anything else is the gateway restarting.
      if (error instanceof GatewayHTTPFailure && error.status === 404) return { kind: 'starting' }
      return { kind: 'restarting' }
    }
  }

  private async finished(progress: HermesUpdateProgress) {
    if (progress.kind !== 'done') return
    await this.gatewayCameBack()
    await this.refresh(true)
  }

  // MARK: - Internals

  private linkChanged() {
    const connection = this.model.connection
    if (this.isDemo || !this.model.onlineLink || connection === this.seenConnection) return
    this.seenConnection = connection
    void this.refresh()
  }

  private setPlugin(progress: PluginProgress | null) {
    this.pluginProgress = progress
    this.changed()
  }

  private setUpdate(progress: HermesUpdateProgress | null) {
    this.updateProgress = progress
    this.changed()
  }

  // MARK: - Demo

  /** The demo's gateway: an older Hermes with 0.23.7 out, no plugin, a plugin update and a config problem. Nothing is contacted. */
  private showDemo() {
    this.hasChecked = true
    this.demoNeedsPlugin = true
    this.mainModel = { model: 'Hermes 4', provider: 'nous' }
    this.update = { currentVersion: '0.23.6', sourceVersion: '0.23.7', updateAvailable: true, canApply: true, rollbackTo: null }
    this.plugins.showDemo()
    this.config.showDemo()
  }

  private async demoInstall() {
    await sleep(this.pollMs)
    this.setPlugin({ kind: 'restarting' })
    await sleep(this.pollMs)
    this.demoNeedsPlugin = false
    this.setPlugin({ kind: 'done' })
  }

  private async demoUpdate(run: number) {
    const steps: HermesUpdateProgress[] = [{ kind: 'waiting', count: 1 }, { kind: 'updating' }, { kind: 'restarting' }]
    for (const step of steps) {
      await sleep(this.pollMs)
      if (run !== this.updateRun) return
      this.setUpdate(step)
    }
    await sleep(this.pollMs)
    if (run !== this.updateRun) return
    this.update = { currentVersion: '0.23.7', sourceVersion: null, updateAvailable: false, canApply: true, rollbackTo: null }
    this.setUpdate({ kind: 'done', version: '0.23.7' })
  }
}

const checkups = new WeakMap<GatewayModel, GatewayCheckup>()

/** The checkup of a gateway's model, made the first time something asks: it lasts as long as the model. */
export function gatewayCheckup(model: GatewayModel): GatewayCheckup {
  let checkup = checkups.get(model)
  if (!checkup) {
    checkup = new GatewayCheckup(model)
    checkups.set(model, checkup)
  }
  return checkup
}

