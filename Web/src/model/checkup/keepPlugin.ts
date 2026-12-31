/**
 * Keeps a gateway's Usual Bot plugin at the one this app was made with, by itself: an older one is
 * replaced and Hermes restarted, once nothing is running there. Decisions in decisions.md › One
 * number for every app. It takes its time, unless someone tapped Update and is waiting for it (`hurry`).
 *
 * Only where someone said yes: an install or update from an app that says it does this pins the
 * plugin to its commit, and Hermes lists the pin (`PluginHealth.pinned`), so every device knows
 * without asking again. Never a newer plugin than this app's, which a device that updated first put
 * there. A build that isn't a release names no commit and does nothing here.
 */
import { describeError } from '@/gateway/errors'
import { local } from '@/lib/storage'
import type { AppModel } from '@/model/AppModel'
import { type GatewayCheckup, gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { updateIsRunning } from '@/model/checkup/hermesUpdate'
import { installUsualPlugin } from '@/model/checkup/usualPluginInstall'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { UsualPlugin } from '@/model/plugin'
import { readAloudModel } from '@/model/voice/readAloud'
import { stopwatch, watch } from '@/model/watch/watch'

/** Said while it happens, as Bots stop answering for a moment, and once it's done. */
/** Short: on the iPhone it's between the list's buttons. */
export const keptPluginWords = { updating: 'Updating gateway…', done: 'Hermes is back' }

export interface KeepTimes {
  /** Between looks at what Hermes is running. */
  lookMs: number
  /** Looks in a row that find nothing running, before it starts. Not the same on every device, so two open at once don't both start. */
  looks: number
  /** How long "updated" shows. */
  doneMs: number
}

const usualTimes = (): KeepTimes => ({ lookMs: 30_000, looks: 3 + Math.floor(Math.random() * 5), doneMs: 6_000 })
/** While someone waits for it on the update screen: two looks still, so a reply between two others isn't cut off. Tests make it short. */
export const whileYouWait = { lookMs: 1_500, looks: 2 }
/** After a try that failed, the next one: the Update button stays there meanwhile. */
const againAfterMs = 24 * 3_600_000
/** Hermes that can't say what it runs isn't asked for long. */
const asksWithoutAnswer = 3

const triedKey = (gatewayId: string) => `pluginTried.${gatewayId}`

/** Whether the app may replace this gateway's plugin by itself: someone said yes, and Hermes can restart. */
export function mayKeep(checkup: GatewayCheckup): boolean {
  const health = checkup.pluginHealth
  return checkup.canRestart && health?.mainEnabled === true && health.pinned !== null
}

const keepers = new WeakMap<GatewayModel, PluginKeeper>()
export const keeperOf = (model: GatewayModel): PluginKeeper | null => keepers.get(model) ?? null

export class PluginKeeper {
  private readonly usual: KeepTimes
  private isHurried = false
  private readonly stops: Array<() => void> = []
  private checkup: GatewayCheckup | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private quiet = 0
  private unanswered = 0
  private seenConnection = -1
  private isBusy = false
  private isStopped = false
  /** It put the plugin in, and something was running again by then: only the restart is left. */
  private owesRestart = false

  constructor(
    private readonly model: GatewayModel,
    private readonly ref: string | null = UsualPlugin.ref,
    times: Partial<KeepTimes> = {}
  ) {
    this.usual = { ...usualTimes(), ...times }
    keepers.set(model, this)
    if (model.isDemo || !ref) return
    this.stops.push(model.plugin.subscribe(() => this.consider()), model.subscribe(() => this.consider()))
    this.consider()
  }

  /** Someone is waiting on the update screen: it starts within seconds of nothing running, also after a try that failed. */
  hurry() {
    local.set(triedKey(this.model.id), null)
    this.owesRestart ||= this.model.plugin.restartOwed
    this.unanswered = 0
    this.setHurried(true)
  }

  /** They went on to their chats, where they may be about to write. */
  relax() {
    this.setHurried(false)
  }

  private setHurried(isHurried: boolean) {
    if (this.isHurried !== isHurried) this.quiet = 0
    this.isHurried = isHurried
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.consider()
  }

  private get times(): KeepTimes {
    return this.isHurried ? { ...this.usual, ...whileYouWait, lookMs: Math.min(this.usual.lookMs, whileYouWait.lookMs) } : this.usual
  }

  stop() {
    this.isStopped = true
    this.stops.splice(0).forEach((stop) => stop())
    this.rest()
  }

  /** Whether there's something to do here, now or once it's quiet. */
  private get wants(): boolean {
    const { model } = this
    if (this.isStopped || !model.onlineLink || !model.http) return false
    // Restarted from its button, or elsewhere.
    if (!model.plugin.restartOwed) this.owesRestart = false
    if (this.owesRestart) return true
    if (!model.plugin.needsUpdate || this.triedLately) return false
    // Made only now: it reads a lot, and most of the time the plugin is up to date.
    if (!this.checkup) {
      this.checkup = gatewayCheckup(model)
      this.stops.push(this.checkup.subscribe(() => this.consider()))
    }
    return mayKeep(this.checkup)
  }

  private get triedLately(): boolean {
    const tried = local.getJSON<{ ref?: unknown; at?: unknown } | null>(triedKey(this.model.id), null)
    return tried?.ref === this.ref && typeof tried.at === 'number' && Date.now() - tried.at < againAfterMs
  }

  private consider() {
    if (this.isBusy || this.isStopped) return
    if (this.model.connection !== this.seenConnection) {
      this.seenConnection = this.model.connection
      this.quiet = this.unanswered = 0
    }
    if (!this.wants) return this.rest()
    if (!this.timer && this.unanswered < asksWithoutAnswer) this.timer = setTimeout(() => void this.look(), this.times.lookMs)
  }

  private rest() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.quiet = 0
    if (this.model.plugin.keeping?.kind === 'waiting') this.model.plugin.keep(null)
  }

  private async look() {
    this.timer = null
    const checkup = this.checkup
    if (!checkup || !this.wants) return this.consider()
    this.isBusy = true
    try {
      const running = await checkup.runningWork()
      this.unanswered = running === null ? this.unanswered + 1 : 0
      const isQuiet = running === 0 && !isHeldHere(checkup)
      if (running !== null && (!this.owesRestart || this.isHurried)) this.model.plugin.keep({ kind: 'waiting', isBusy: !isQuiet })
      this.quiet = isQuiet ? this.quiet + 1 : 0
      if (this.quiet >= this.times.looks && this.wants) await this.update(checkup)
    } finally {
      this.isBusy = false
      this.consider()
    }
  }

  private async update(checkup: GatewayCheckup) {
    const { model } = this
    this.quiet = 0
    const ms = stopwatch()
    if (!this.owesRestart) {
      // Another device may have done it since.
      await model.plugin.refresh(model.http!)
      if (!model.plugin.needsUpdate) return
      const from = model.plugin.pluginVersion
      // Written down first: a gateway this breaks isn't tried again by the next start.
      local.setJSON(triedKey(model.id), { ref: this.ref, at: Date.now() })
      watch('plugin.keep_started', { from, to: UsualPlugin.version })
      model.plugin.keep({ kind: 'updating' })
      try {
        await installUsualPlugin(model)
      } catch (error) {
        watch('plugin.keep_failed', { ms: ms(), at: 'install' })
        return model.plugin.keep({ kind: 'failed', message: describeError(error) })
      }
      this.owesRestart = true
      // The install takes a while, and a restart stops whatever began since.
      if ((await checkup.runningWork()) !== 0 || isHeldHere(checkup)) return model.plugin.keep(null)
    }
    model.plugin.keep({ kind: 'updating' })
    const isDone = await checkup.restartToFinish()
    // A restart that didn't happen stays on the plugin's own row, with its button.
    this.owesRestart = false
    watch(isDone ? 'plugin.kept' : 'plugin.keep_failed', { ms: ms(), ...(!isDone && { at: 'restart' }) })
    if (!isDone) return model.plugin.keep(null)
    if (model.plugin.needsUpdate) return model.plugin.keep({ kind: 'failed', message: 'Hermes still runs the older plugin.' })
    model.plugin.keep({ kind: 'done' })
    setTimeout(() => model.plugin.keeping?.kind === 'done' && model.plugin.keep(null), this.times.doneMs)
  }
}

/** What Hermes doesn't count as running: this device's call between two replies, or an update or restart from here. */
const isHeldHere = (checkup: GatewayCheckup) =>
  readAloudModel.inCall || checkup.isRestarting || updateIsRunning(checkup.updateProgress) || checkup.plugins.isRunning

/** Keeps the plugin of whichever gateway is in use. Returns the way to stop. */
export function keepPlugin(app: AppModel): () => void {
  GatewayStore.onWipe(forgetTries)
  let keeper = app.active ? new PluginKeeper(app.active) : null
  const off = app.events.on('activeChanged', (model) => {
    keeper?.stop()
    keeper = model ? new PluginKeeper(model) : null
  })
  return () => {
    off()
    keeper?.stop()
  }
}

const forgetTries = (gatewayId: string) => local.set(triedKey(gatewayId), null)
