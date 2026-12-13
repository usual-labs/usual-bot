/**
 * Port of HermesKit/Gateway/CloudMachines.swift's passes and AppModel+Cloud.swift's
 * `addCloudMachine`, on the server, which keeps every sign-in.
 *
 * A Hermes Cloud machine comes through a Hermes this server is already signed in to (Hermes 1.0's
 * `/api/cloud/*`, under that Hermes's default-profile Nous sign-in). It's saved as an ordinary
 * gateway whose tokens are a machine pass (`provider === passProvider`, no refresh token) and whose
 * `cloud` names the home gateway, machine and Nous account. The machine's Webapp takes the pass as
 * a bearer on every route, `ws-ticket` included, so only renewal differs: the home is asked for a
 * new pass with the current one as `rejectedToken`, so the answer is always a new one.
 */
import { randomUUID } from 'node:crypto'
import { MAX_GATEWAYS } from '../shared/api.js'
import { isAllowedGateway, normalizeAddress } from './address.js'
import { GatewayError, type GatewaySession, signInRequired } from './gateway.js'
import type { SavedGateway, StateStore, Tokens } from './state.js'

/** `Tokens.provider` of a sign-in that's a Cloud machine's pass. */
export const passProvider = 'hermes-cloud-pass'

/** A gateway's name until it's given one, so lists show a name rather than an address: "Hermes", then "Hermes 2". */
export function newGatewayName(gateways: Array<Pick<SavedGateway, 'name'>>): string {
  const taken = new Set(gateways.map((gateway) => gateway.name))
  if (!taken.has('Hermes')) return 'Hermes'
  let number = 2
  while (taken.has(`Hermes ${number}`)) number += 1
  return `Hermes ${number}`
}

const escaped = (part: string) => encodeURIComponent(part)

/**
 * A pass for `machine` from `home`, which its Webapp takes as a bearer. `rejected` is one the
 * machine refused, so the home mints a new one rather than hand it back.
 */
export async function mintPass(home: GatewaySession, machine: string, account: string, rejected?: string): Promise<Tokens> {
  const response = await home.fetch(`/api/cloud/agents/${escaped(machine)}/token?account=${escaped(account)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(rejected ? { rejectedToken: rejected } : {})
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { detail?: { message?: unknown } | string } | null
    const detail = typeof body?.detail === 'string' ? body.detail : typeof body?.detail?.message === 'string' ? body.detail.message : ''
    throw new GatewayError(response.status, 'cloud_pass', detail || `The Hermes that lists this machine answered ${response.status} for its pass.`)
  }
  const pass = (await response.json()) as { accessToken?: unknown; expiresIn?: unknown }
  if (typeof pass.accessToken !== 'string' || !pass.accessToken) {
    throw new GatewayError(502, 'cloud_pass', 'The Hermes that lists this machine sent a pass Usual Bot doesn’t understand.')
  }
  const lifetime = typeof pass.expiresIn === 'number' && pass.expiresIn > 0 ? pass.expiresIn : 300
  return { accessToken: pass.accessToken, refreshToken: '', expiresAt: Math.floor(Date.now() / 1000 + lifetime), provider: passProvider, userId: '' }
}

/**
 * A new pass for a machine whose pass ran out or was refused. 403, 404 and 409 from the home, or a
 * home no longer on this server, end the machine's sign-in: signed out of Nous there, or the
 * machine is gone from its list. Anything else is retried like a network failure.
 */
export async function renewPass(saved: SavedGateway, current: string, homeSession: (id: string) => GatewaySession | null): Promise<Tokens> {
  const link = saved.cloud
  const home = link ? homeSession(link.home) : null
  if (!link || !home) throw signInRequired()
  try {
    return await mintPass(home, link.machine, link.account, current)
  } catch (error) {
    if (error instanceof GatewayError && (error.status === 401 || [403, 404, 409].includes(error.status))) throw signInRequired()
    throw error
  }
}

export interface AddCloudMachine {
  machine: string
  account: string
  name: string
}

/**
 * The machine's Webapp, `dashboardUrl` in the home's own list. Read here rather than taken from the
 * page, so the pass only ever goes where the home says the machine is.
 */
async function machineAddress(home: GatewaySession, request: AddCloudMachine): Promise<string> {
  const response = await home.fetch('/api/cloud/machines')
  const body = (response.ok ? await response.json().catch(() => null) : null) as { accounts?: unknown } | null
  const accounts = Array.isArray(body?.accounts) ? (body.accounts as Array<{ account?: { id?: unknown }; machines?: unknown }>) : []
  const machines = accounts.find((entry) => entry?.account?.id === request.account)?.machines
  const row = Array.isArray(machines) ? (machines as Array<{ id?: unknown; dashboardUrl?: unknown }>).find((item) => item?.id === request.machine) : undefined
  const listed = typeof row?.dashboardUrl === 'string' && /^https?:\/\//i.test(row.dashboardUrl) ? row.dashboardUrl : null
  if (!listed) throw new GatewayError(404, 'unknown_machine', `${request.name.trim() || 'That machine'} isn’t ready in this Hermes’s list. Reload the list and try again.`)
  try {
    return normalizeAddress(listed)
  } catch (error) {
    throw new GatewayError(400, 'bad_address', (error as Error).message)
  }
}

/**
 * Adds a running machine as a gateway, signed in with a pass from `home`. A machine already on
 * this server is answered as it is. Starting one that's asleep is the page's, after it asked.
 * `allowed` is the deployer's `USUALBOT_ALLOWED_GATEWAYS`, which a machine keeps to like any gateway.
 */
export async function addCloudMachine(store: StateStore, home: GatewaySession, request: AddCloudMachine, allowed: readonly string[] = []): Promise<SavedGateway> {
  const address = await machineAddress(home, request)
  if (!isAllowedGateway(allowed, address)) {
    throw new GatewayError(403, 'not_allowed', 'This server only connects to the gateways its deployer allowed (USUALBOT_ALLOWED_GATEWAYS).')
  }
  const existing = (await store.read()).gateways.find((gateway) => gateway.address === address)
  if (existing?.tokens) return existing
  const tokens = await mintPass(home, request.machine, request.account)
  // Checked again after the pass: the list could have changed meanwhile.
  const added = await store.update((state) => {
    const again = state.gateways.find((gateway) => gateway.address === address)
    if (again) {
      again.tokens = tokens
      again.cloud = { home: home.id, machine: request.machine, account: request.account }
      return again
    }
    // The machine counts against the limit like any gateway (decisions.md › Gateways).
    if (state.gateways.length >= MAX_GATEWAYS) return null
    const gateway: SavedGateway = {
      id: randomUUID(),
      name: request.name.trim() || newGatewayName(state.gateways),
      address,
      tokens,
      cloud: { home: home.id, machine: request.machine, account: request.account }
    }
    state.gateways.push(gateway)
    return gateway
  })
  if (!added) throw new GatewayError(409, 'too_many', `Usual Bot keeps ${MAX_GATEWAYS} gateways at most. Sign out of one to add a machine.`)
  return added
}
