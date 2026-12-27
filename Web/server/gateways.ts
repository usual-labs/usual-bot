/**
 * The saved gateways: listing, adding, renaming and removing them, and who one says you are. Our
 * server's routes call these, and so does the iPhone trial, on the phone (Mobile/src/phone/gateways.ts),
 * so nothing here is Node's.
 */
import { type AccountInfo, type AddGatewayRequest, type GatewaySummary, MAX_GATEWAYS, type SharedSettings } from '../shared/api.js'
import { isAllowedGateway, normalizeAddress } from './address.js'
import { newGatewayName } from './cloud.js'
import { GatewayError, type GatewaySession, unknownGateway } from './gateway.js'
import type { SavedGateway, SavedState } from './savedState.js'

/** What the page may know of a gateway: never its tokens. */
export const summaryOf = (gateway: SavedGateway): GatewaySummary => ({
  id: gateway.id,
  name: gateway.name,
  address: gateway.address,
  signedIn: Boolean(gateway.tokens),
  provider: gateway.tokens?.provider,
  userId: gateway.tokens?.userId,
  cloudHome: gateway.cloud?.home
})

/** Adds the gateway at an address, signed out; one already there is given back as it is. */
export async function addGateway(store: SavedState, request: AddGatewayRequest, allowed: readonly string[] = []): Promise<GatewaySummary> {
  let address: string
  try {
    address = normalizeAddress(request.address)
  } catch (error) {
    throw new GatewayError(400, 'bad_address', (error as Error).message)
  }
  if (!isAllowedGateway(allowed, address)) {
    throw new GatewayError(403, 'not_allowed', 'This server only connects to the gateways its deployer allowed (USUALBOT_ALLOWED_GATEWAYS).')
  }
  const added = await store.update((state) => {
    const existing = state.gateways.find((gateway) => gateway.address === address)
    if (existing) return existing
    if (state.gateways.length >= MAX_GATEWAYS) return null
    const gateway: SavedGateway = { id: crypto.randomUUID(), name: request.name?.trim() || newGatewayName(state.gateways), address }
    state.gateways.push(gateway)
    return gateway
  })
  if (!added) throw new GatewayError(409, 'too_many', `Usual Bot keeps ${MAX_GATEWAYS} gateways at most. Remove one first.`)
  return summaryOf(added)
}

export async function renameGateway(store: SavedState, id: string, name: string | undefined): Promise<GatewaySummary> {
  const renamed = await store.update((state) => {
    const gateway = state.gateways.find((item) => item.id === id)
    if (gateway && name?.trim()) gateway.name = name.trim()
    return gateway
  })
  if (!renamed) throw unknownGateway()
  return summaryOf(renamed)
}

export async function removeGateway(store: SavedState, id: string) {
  await store.update((state) => {
    state.gateways = state.gateways.filter((gateway) => gateway.id !== id)
  })
}

/** Keeps `settings` beside what's there: each part of the page saves its own keys. */
export async function saveShared(store: SavedState, id: string, settings: SharedSettings) {
  await store.update((state) => {
    const gateway = state.gateways.find((item) => item.id === id)
    if (gateway) gateway.shared = { ...gateway.shared, ...settings }
  })
}

/** Who the gateway says you're signed in as. Empty when it doesn't say. */
export async function accountOf(session: GatewaySession): Promise<AccountInfo> {
  const response = await session.fetch('/api/auth/me')
  const body = response.ok ? ((await response.json().catch(() => ({}))) as Record<string, unknown>) : {}
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
  return { displayName: text(body.display_name ?? body.displayName), email: text(body.email) }
}
