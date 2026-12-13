/**
 * Port of HermesKit/Gateway/CloudMachines.swift and HermesKit/Stores/AppModel+Cloud.swift, for the
 * page: the Hermes Cloud machines a Hermes lists, for Settings › Gateway and Add Gateway.
 *
 * Read through that Hermes's own routes (`hermes_cli/web_routers/cloud.py`), which run under its
 * main Bot's Nous sign-in. Reading the list never wakes a machine: only Start does, and only when
 * you ask. Adding one is our server's (`server/cloud.ts`), which keeps its pass; the page then
 * switches to it as to any gateway signed in just now.
 */
import { MAX_GATEWAYS } from '@shared/api'
import { api } from '@/api'
import { describeError } from '@/gateway/errors'
import { type GatewayHTTP, GatewayHTTPFailure, gatewayHTTP } from '@/gateway/http'
import type { AppModel } from '@/model/AppModel'
import { Observable } from '@/model/observable'

export type CloudMachineState = 'running' | 'asleep' | 'starting'

/** A Hermes Cloud machine, as the connected Hermes lists it from Nous. */
export interface CloudMachine {
  id: string
  name: string
  /** The Nous account it's listed under, which Start and the pass name. */
  account: string
  /** Its Webapp. Nous gives it one once it's set up. */
  address: string | null
  state: CloudMachineState
}

/** Not read yet, or no Cloud routes (before 1.0): `hidden`. Not signed in to Nous: `needsSignIn`. */
export type CloudPhase = { kind: 'hidden' } | { kind: 'needsSignIn' } | { kind: 'ready' } | { kind: 'failed'; message: string }

/** Codes the Cloud routes answer when the Hermes's Nous sign-in can't list or open machines (`state.SIGN_IN_REFUSAL_CODES`). */
const signInCodes = new Set(['insufficient_scope', 'cloud_scope_required', 'portal_signin_required', 'org_selection_required'])

/** One of `/api/cloud/machines`' machines. Not the Hermes asked (`self`), and not one Nous no longer lists (`missing`). */
export function cloudMachine(row: Record<string, unknown>, account: string): CloudMachine | null {
  if (typeof row?.id !== 'string' || row.self === true || row.missing === true) return null
  const name = typeof row.name === 'string' && row.name.trim() ? row.name : row.id
  const address = typeof row.dashboardUrl === 'string' && /^https?:\/\//i.test(row.dashboardUrl) ? row.dashboardUrl : null
  const state: CloudMachineState =
    row.status === 'STARTING' ? 'starting' : row.asleep === true || row.isSleeping === true || row.status !== 'RUNNING' ? 'asleep' : 'running'
  return { id: row.id, name, account, address, state }
}

/** What a listing says: the install account's machines (only the first account, the one this Hermes signs in as). `listing` is true while the Hermes is still making its first list. */
export function readListing(body: unknown, previous: CloudPhase): { phase: CloudPhase; machines: CloudMachine[] | null; listing: boolean } {
  const accounts = (body as { accounts?: unknown } | null)?.accounts
  const first = Array.isArray(accounts) ? (accounts[0] as Record<string, unknown> | undefined) : undefined
  if (!first) return { phase: { kind: 'needsSignIn' }, machines: [], listing: false }
  const account = typeof (first.account as { id?: unknown } | undefined)?.id === 'string' ? String((first.account as { id: string }).id) : ''
  if (typeof first.errorCode === 'string' && signInCodes.has(first.errorCode)) return { phase: { kind: 'needsSignIn' }, machines: [], listing: false }
  const rows = Array.isArray(first.machines) ? (first.machines as Array<Record<string, unknown>>) : []
  // A failed listing keeps the last good machines, so an error with none says so.
  if (!rows.length && typeof first.error === 'string' && first.error.trim()) {
    return { phase: previous.kind === 'ready' ? previous : { kind: 'failed', message: first.error }, machines: null, listing: false }
  }
  const machines = rows.flatMap((row) => cloudMachine(row, account) ?? [])
  return { phase: { kind: 'ready' }, machines, listing: !rows.length && typeof first.listedAt !== 'number' }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export class CloudMachines extends Observable {
  phase: CloudPhase = { kind: 'hidden' }
  machines: CloudMachine[] = []
  isLoading = false
  /** The machine being started or added, and how far it got. */
  adding: { id: string; step: 'starting' | 'connecting' } | null = null
  /** What went wrong adding one, under the list. */
  problem: string | null = null
  /** How long to wait between looks while a machine starts, and how many looks before giving up. */
  startPollMs = 4000
  startLooks = 45
  /** Which Hermes `machines` came from, so another's list never shows under this one. */
  private listedFrom: string | null = null

  constructor(
    private readonly app: AppModel,
    private readonly httpFor: (gatewayId: string) => GatewayHTTP = gatewayHTTP
  ) {
    super()
    if (app.isDemo) this.showDemo()
  }

  /** The Hermes whose machines show: the gateway in use, or the one Add Gateway left. */
  get homeId(): string | null {
    return this.app.returnGatewayId ?? this.app.active?.id ?? null
  }

  /** Room for one more gateway. Add Gateway already left one, so it's counted as in the list. */
  get canAdd(): boolean {
    return this.app.gateways.length < MAX_GATEWAYS
  }

  /** The gateway this server keeps for `machine`, if any. */
  savedGateway(machine: CloudMachine) {
    if (!machine.address) return null
    const address = machine.address.replace(/\/+$/, '').toLowerCase()
    return this.app.gateways.find((gateway) => gateway.address.toLowerCase() === address) ?? null
  }

  /** Reads the list as the Hermes has it. A Hermes that hasn't listed yet answers while it lists: look again a few times. */
  async load() {
    if (this.app.isDemo) return
    const home = this.homeId
    if (!home) return this.clear()
    if (this.listedFrom !== home) {
      this.phase = { kind: 'hidden' }
      this.machines = []
      this.problem = null
      this.changed()
    }
    for (let look = 0; look < 3; look++) {
      if (look > 0) await sleep(this.startPollMs)
      if (!(await this.read(home, '/api/cloud/machines', 'GET'))) return
    }
  }

  /** Lists again now (asks Nous, not the machines). */
  async refresh() {
    if (this.app.isDemo) return
    const home = this.homeId
    if (home) await this.read(home, '/api/cloud/machines/refresh', 'POST')
  }

  clear() {
    if (this.app.isDemo) return
    this.phase = { kind: 'hidden' }
    this.machines = []
    this.adding = null
    this.problem = null
    this.listedFrom = null
    this.changed()
  }

  /** Adds `machine` as a gateway and switches to it, starting it first if it's asleep. Ask before calling this for one that's asleep: starting it runs on the Hermes Cloud plan. */
  async add(machine: CloudMachine) {
    this.problem = null
    const home = this.homeId
    if (this.adding || !home) return this.changed()
    const saved = this.savedGateway(machine)
    if (saved) {
      if (saved.signedIn) this.app.switchTo(saved.id)
      return this.changed()
    }
    if (!this.canAdd) {
      this.problem = 'Usual Bot connects to two gateways at most. Sign out of one to add a machine.'
      return this.changed()
    }
    try {
      let running = machine
      if (machine.state !== 'running') running = this.app.isDemo ? await this.startDemo(machine) : await this.start(home, machine)
      if (this.app.isDemo) throw new Error('The demo doesn’t connect to Hermes.')
      if (!running.address) throw new Error(`${machine.name} is still starting. Try again in a minute.`)
      this.setAdding({ id: machine.id, step: 'connecting' })
      await api.addCloudMachine(home, { machine: running.id, account: running.account, name: running.name, address: running.address })
      this.setAdding(null)
      // Reading the server's gateways puts the one signed in just now in use.
      await this.app.reload()
    } catch (error) {
      this.adding = null
      this.problem = describeError(error)
      this.changed()
    }
  }

  /** Starts `machine` if it's asleep, then waits until Nous says it's running, with its Webapp. */
  private async start(home: string, machine: CloudMachine): Promise<CloudMachine> {
    this.setAdding({ id: machine.id, step: 'starting' })
    if (machine.state === 'asleep') {
      await this.httpFor(home)(`/api/cloud/agents/${encodeURIComponent(machine.id)}/start?account=${encodeURIComponent(machine.account)}`, { method: 'POST' })
    }
    for (let look = 0; look < this.startLooks; look++) {
      await this.refresh()
      const now = this.machines.find((item) => item.id === machine.id)
      if (now?.state === 'running' && now.address) return now
      await sleep(this.startPollMs)
    }
    throw new Error(`${machine.name} is still starting. Try again in a minute.`)
  }

  /** Reads the list. Answers whether the Hermes is still making its first one. */
  private async read(home: string, path: string, method: string): Promise<boolean> {
    if (this.isLoading) return false
    this.isLoading = true
    this.changed()
    try {
      const body = await this.httpFor(home)<unknown>(path, { method })
      if (this.homeId !== home) return false
      this.listedFrom = home
      const read = readListing(body, this.phase)
      this.phase = read.phase
      if (read.machines) this.machines = read.machines
      return read.listing
    } catch (error) {
      if (error instanceof GatewayHTTPFailure && error.status === 409) {
        // Not signed in to Nous (`PORTAL_SIGNIN_STATUS`).
        this.phase = { kind: 'needsSignIn' }
        this.machines = []
      } else if (error instanceof GatewayHTTPFailure && (error.status === 404 || typeof error.body === 'string')) {
        // Before Hermes 1.0, or a Hermes without the Webapp's Cloud routes (which may answer with its page).
        this.phase = { kind: 'hidden' }
        this.machines = []
      } else if (this.phase.kind !== 'ready') {
        this.phase = { kind: 'failed', message: describeError(error) }
      }
      return false
    } finally {
      this.isLoading = false
      this.changed()
    }
  }

  private setAdding(adding: CloudMachines['adding']) {
    this.adding = adding
    this.changed()
  }

  /** Two made-up machines, one asleep. Starting one only pretends to. */
  private showDemo() {
    this.startPollMs = 1200
    this.machines = [
      { id: 'studio', name: 'Studio', account: 'demo-account', address: 'https://studio.hermes.example.com', state: 'running' },
      { id: 'night-shift', name: 'Night Shift', account: 'demo-account', address: 'https://night-shift.hermes.example.com', state: 'asleep' }
    ]
    this.phase = { kind: 'ready' }
  }

  /** The demo's Start: a moment of starting, then running. It never contacts anything. */
  private async startDemo(machine: CloudMachine): Promise<CloudMachine> {
    this.setAdding({ id: machine.id, step: 'starting' })
    this.machines = this.machines.map((item) => (item.id === machine.id ? { ...item, state: 'starting' } : item))
    this.changed()
    await sleep(this.startPollMs)
    const running: CloudMachine = { ...machine, state: 'running' }
    this.machines = this.machines.map((item) => (item.id === machine.id ? running : item))
    return running
  }
}

const lists = new WeakMap<AppModel, CloudMachines>()

/** The app's Cloud machines list, made the first time something asks. */
export function cloudMachines(app: AppModel): CloudMachines {
  let list = lists.get(app)
  if (!list) {
    list = new CloudMachines(app)
    lists.set(app, list)
  }
  return list
}
