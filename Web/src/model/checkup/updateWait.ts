/**
 * After you tap Update: the app starts again, and when the new version brings a newer plugin, the
 * update screen stays while Hermes gets it and restarts. What it shows, and when it's over, for both
 * apps. The work is the keeper's (`keepPlugin.ts`), which this only tells to hurry.
 *
 * What the gateway had is written down before the app restarts, so the new version knows at once
 * whether there's anything to wait for. Most releases leave the plugin as it is, and those open on
 * your chats as ever.
 */
import type { Scene } from '@artwork/updating/figure.js'
import { local } from '@/lib/storage'
import type { AppModel } from '@/model/AppModel'
import { type GatewayCheckup, gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { keeperOf, mayKeep } from '@/model/checkup/keepPlugin'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { isOlderPlugin, UsualPlugin } from '@/model/plugin'
import { watch } from '@/model/watch/watch'

export type { Scene }

/** Where the gateway's part is. */
export type UpdateStep = 'updating' | 'busy' | 'restarting' | 'done' | 'failed'

export const updateSteps: Record<UpdateStep, { scene: Scene; title: string; line: string }> = {
  updating: { scene: 'puzzle', title: 'Updating your gateway', line: 'Bots answer again in a moment.' },
  busy: { scene: 'tea', title: 'Your Bots are still working', line: 'The gateway updates when they finish.' },
  restarting: { scene: 'asleep', title: 'Hermes is restarting', line: 'Usually under a minute.' },
  done: { scene: 'party', title: 'Hermes is back', line: 'Everything is up to date.' },
  failed: { scene: 'failed', title: 'Your gateway didn’t update', line: '' }
}

/** Before the app starts again. */
export const startingAgain = { title: 'Updating…', line: 'Usual Bot starts again in a moment.' }

/** Tests make them short. */
export const updateTimes = {
  /** Until she has caught the parcel: the app starts again after that. */
  caughtMs: 2_800,
  /** How long "Hermes is back" stays. */
  doneMs: 4_000,
  /** With nothing heard from the gateway for this long, your chats say what's wrong better than this screen. */
  patienceMs: 30_000
}
/** An app opened later than this wasn't opened by the update. */
const freshMs = 5 * 60_000

const key = 'updateUsed'
interface Used {
  at: number
  gatewayId: string
  plugin: string | null
}

/** Just before the app starts again on the version you tapped Update for. */
export function noteUpdateUsed(app: AppModel) {
  const model = app.active
  if (!model || model.isDemo || !model.plugin.isInstalled || !mayKeep(gatewayCheckup(model))) return
  local.setJSON(key, { at: Date.now(), gatewayId: model.id, plugin: model.plugin.pluginVersion } satisfies Used)
}

/** What the version before this one wrote down, while it's fresh and this one brings a newer plugin. */
function usedJustNow(): Used | null {
  const used = local.getJSON<Used | null>(key, null)
  return used && UsualPlugin.ref && Date.now() - used.at < freshMs && isOlderPlugin(used.plugin) ? used : null
}

export class UpdateWait extends Observable {
  step: UpdateStep | null = null
  /** What went wrong, in Hermes's words or the restart's. */
  problem: string | null = null
  private model: GatewayModel | null = null
  private checkup: GatewayCheckup | null = null
  private wasUpdating = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private stops: Array<() => void> = []

  get isOpen(): boolean {
    return this.step !== null
  }

  /** Known before there's an app to `begin` with, so her picture can stay up until then. */
  get isComing(): boolean {
    return usedJustNow() !== null
  }

  /** Once, as the app starts, after `keepPlugin`. Returns the way to stop. */
  begin(app: AppModel): () => void {
    const used = usedJustNow()
    local.set(key, null)
    const model = app.active
    if (used && model && !model.isDemo && used.gatewayId === model.id) {
      this.model = model
      this.checkup = gatewayCheckup(model)
      const heard = () => this.heard()
      this.stops = [model.plugin.subscribe(heard), this.checkup.subscribe(heard), app.events.on('activeChanged', () => this.leave())]
      this.goOn()
    }
    return () => this.leave()
  }

  tryAgain() {
    if (this.step === 'failed' && this.model) this.goOn()
  }

  /** Go to Chats, or it's over. The keeper goes on, at its usual pace. */
  leave() {
    this.stops.splice(0).forEach((stop) => stop())
    this.wait(null)
    if (this.step === null) return
    if (this.model) {
      keeperOf(this.model)?.relax()
      // Said here already.
      if (this.step === 'done') this.model.plugin.keep(null)
    }
    this.model = this.checkup = null
    this.step = null
    this.changed()
  }

  /** The demo, for pictures. */
  showDemo(step: UpdateStep) {
    this.problem = step === 'failed' ? 'Hermes hasn’t come back yet. If it doesn’t soon, check it where it runs.' : null
    this.step = step
    this.changed()
  }

  private goOn() {
    this.wasUpdating = false
    this.show('updating')
    this.wait(updateTimes.patienceMs)
    keeperOf(this.model!)?.hurry()
  }

  private heard() {
    const { model, checkup } = this
    if (!model || !checkup || this.step === 'done') return
    const { plugin } = model
    const keeping = plugin.keeping
    if (keeping?.kind === 'updating') {
      this.wasUpdating = true
      this.wait(null)
      // Between Hermes answering again and it being done, she stays asleep.
      return this.show(checkup.isRestarting || this.step === 'restarting' ? 'restarting' : 'updating')
    }
    // Also when another device did it, or Hermes came back later than anyone waited.
    if (keeping?.kind === 'done' || (model.onlineLink && plugin.isInstalled && !plugin.needsUpdate && !plugin.restartOwed && !checkup.isRestarting)) {
      this.show('done')
      return this.wait(updateTimes.doneMs)
    }
    if (this.step === 'failed') return
    if (keeping?.kind === 'failed') return this.fail(keeping.message)
    if (keeping?.kind === 'waiting') {
      this.wait(null)
      this.wasUpdating = false
      return this.show(keeping.isBusy ? 'busy' : 'updating')
    }
    if (this.wasUpdating) {
      this.wasUpdating = false
      if (checkup.restartProblem) return this.fail(checkup.restartProblem)
      // Something began as it installed, or this Hermes can't be restarted from here: the plugin's row says the rest.
      this.wait(updateTimes.patienceMs)
    }
  }

  private fail(problem: string) {
    this.wait(null)
    this.problem = problem
    this.show('failed')
  }

  private show(step: UpdateStep) {
    if (step !== 'failed') this.problem = null
    if (this.step === step) return
    this.step = step
    watch('update.wait', { step })
    this.changed()
  }

  /** Leaves after `ms`, unless something is heard first. */
  private wait(ms: number | null) {
    if (this.timer) clearTimeout(this.timer)
    this.timer = ms === null ? null : setTimeout(() => this.leave(), ms)
  }
}

/** The one this app has. */
export const updateWait = new UpdateWait()
