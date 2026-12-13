/**
 * Port of the first-run state of HermesKit/Stores/AppModel.swift (`firstRunPath`, `youreIn`,
 * `requestedFirstBot`, `requestedBringOver`) and AppModel+Checkup.swift's `offerYoureIn` and
 * `startAfterSignIn`.
 *
 * How you said you're starting, on the Welcome screen, decides what follows the sign-in it leads
 * to: moving opens Bring Over, new shows "What should it help with?", and otherwise You're In, once
 * per gateway address in this browser. One sheet after sign-in, not two (decisions.md › First run).
 */
import type { GatewaySummary } from '@shared/api'
import { local } from '@/lib/storage'
import type { AppModel } from '@/model/AppModel'
import { Observable } from '@/model/observable'

/** I use Hermes, I'm moving from another bot, I'm new to this. */
export type FirstRunPath = 'hermes' | 'moving' | 'new'

/** The addresses You're In has shown for in this browser. */
const shownKey = 'youreInShown'

export class FirstRun extends Observable {
  /** The Welcome's choice, until the sign-in it led to. */
  path: FirstRunPath | null = null
  /** The gateway whose You're In shows. */
  youreIn: string | null = null
  /** "I'm new", signed in: their first Bot. */
  requestedFirstBot = false
  /** "I'm moving", signed in: Bring Over, which `openBringOver` opens. */
  requestedBringOver = false

  constructor(app: AppModel) {
    super()
    app.events.on('gatewayAdded', (gateway) => this.afterSignIn(gateway))
  }

  choose(path: FirstRunPath | null) {
    if (this.path === path) return
    this.path = path
    this.changed()
  }

  /** After a gateway is added here: what the Welcome's choice leads to, with You're In only on the gateway's first sign-in in this browser. */
  afterSignIn(gateway: GatewaySummary) {
    const shown = local.getJSON<unknown>(shownKey, [])
    const addresses = Array.isArray(shown) ? shown.filter((item): item is string => typeof item === 'string') : []
    const firstTime = !addresses.includes(gateway.address)
    if (firstTime) local.setJSON(shownKey, [...addresses, gateway.address])
    const path = this.path
    this.path = null
    if (path === 'moving') this.requestedBringOver = true
    else if (path === 'new') this.requestedFirstBot = true
    else if (firstTime) this.youreIn = gateway.id
    this.changed()
  }

  closeYoureIn() {
    if (this.youreIn === null) return
    this.youreIn = null
    this.changed()
  }

  closeFirstBot() {
    if (!this.requestedFirstBot) return
    this.requestedFirstBot = false
    this.changed()
  }

  /** Bring Over took the request (or it was handed to Ask Hermes). */
  tookBringOver() {
    if (!this.requestedBringOver) return
    this.requestedBringOver = false
    this.changed()
  }

  /** The demo's switches: `?demo-youre-in`, `?demo-first-bot`. */
  showDemo(flags: URLSearchParams, gatewayId: string | null) {
    if (flags.has('demo-youre-in')) this.youreIn = gatewayId
    if (flags.has('demo-first-bot')) this.requestedFirstBot = true
  }
}

const runs = new WeakMap<AppModel, FirstRun>()

/** The app's first-run state, made the first time something asks (the page does at once). */
export function firstRun(app: AppModel): FirstRun {
  let run = runs.get(app)
  if (!run) {
    run = new FirstRun(app)
    runs.set(app, run)
  }
  return run
}
