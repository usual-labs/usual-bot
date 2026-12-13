/**
 * Port of HermesKit/Apps/ConnectorList.swift.
 *
 * The apps a Bot can connect through the Nous Portal (Hermes's hosted connectors, such as Gmail or
 * Slack), apart from its MCP servers. The accounts belong to the Nous Portal sign-in of the Bot's
 * profile, and the Bot uses them through Hermes's own tools. Everything goes through the socket's
 * `connectors.*` methods with an account owner.
 */
import { type ConnectionTarget, describeConnectorError, parseTarget, rpcCode, targetTitle, type TargetState } from '@/model/apps/connectionTarget'
import { Observable } from '@/model/observable'
import type { RPCSource } from '@/model/profile/http'
import { isObject, nonBlank, str } from '@/model/routines/routine'

/** `unavailable`: this gateway or profile has no hosted connectors (no Nous Portal account). */
export type ConnectorPhase = 'loading' | 'ready' | 'unavailable' | 'failed'

export interface Connector {
  slug: string
  name: string
  summary?: string
  isConnected: boolean
  /** The vendor's words when the account needs attention. */
  statusReason?: string
  /** Its accounts' IDs, which Disconnect removes. Retired ones are left alone. */
  accountIds: string[]
}

/** A connect under way (`waiting`: the vendor's page is open; Hermes reports when you're done), or why the last one didn't finish. */
export type Connecting = { kind: 'starting' } | { kind: 'waiting' } | { kind: 'failed'; message: string }

const owner = { type: 'account' }
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export class ConnectorList extends Observable {
  readonly profile: string
  phase: ConnectorPhase = 'loading'
  failure: string | null = null
  connectors: Connector[] = []
  connecting = new Map<string, Connecting>()
  disconnecting = new Set<string>()
  notice: string | null = null
  problem: string | null = null
  /** The demo connects without a gateway. */
  isDemo = false

  /** Connects under way, by app: Hermes's operation for each. */
  private operations = new Map<string, string>()
  private refreshing = false

  constructor(
    profile: string,
    private readonly rpc: RPCSource,
    private readonly pollIntervalMs = 2000
  ) {
    super()
    this.profile = profile
  }

  /** Reloads the apps and which are connected. Keeps the old list if the reload fails. */
  async refresh() {
    const rpc = this.rpc()
    if (this.isDemo || this.refreshing || !rpc) return
    this.refreshing = true
    try {
      const listed = await rpc.request<unknown>('connectors.list', { owner, profile: this.profile }, 45_000)
      if (!isObject(listed) || listed.available !== true) {
        this.connectors = []
        this.phase = 'unavailable'
        return
      }
      const [catalog, accounts] = await Promise.all([
        rpc.request<unknown>('connectors.catalog', { profile: this.profile }).catch(() => null),
        rpc.request<unknown>('connectors.accounts', { profile: this.profile }).catch(() => null)
      ])
      this.connectors = mergeConnectors(listed, catalog, accounts)
      this.phase = 'ready'
    } catch (error) {
      if (rpcCode(error) === 4031) {
        this.connectors = []
        this.phase = 'unavailable'
      } else if (this.phase !== 'ready') {
        this.phase = 'failed'
        this.failure = describeConnectorError(error)
      }
    } finally {
      this.refreshing = false
      this.changed()
    }
  }

  /**
   * Starts connecting `connector`, opens the vendor's page with `open`, and waits until Hermes says
   * it's connected, the attempt fails or five minutes pass. `open(null)`: no page is coming.
   */
  async connect(connector: Connector, open: (url: string | null) => void) {
    const current = this.connecting.get(connector.slug)
    if (current?.kind === 'starting' || current?.kind === 'waiting') return
    this.notice = null
    this.problem = null
    this.setConnecting(connector.slug, { kind: 'starting' })
    if (this.isDemo) {
      open(null)
      this.setConnecting(connector.slug, { kind: 'waiting' })
      await sleep(2000)
      this.finish(connector, 'connected')
      return
    }
    const rpc = this.rpc()
    if (!rpc) {
      open(null)
      return
    }
    let opened = false
    const openOnce = (url: string | null) => {
      if (opened) return
      opened = true
      open(url)
    }
    try {
      const started = await rpc.request<unknown>('connectors.connect', { owner, profile: this.profile, connectors: [connector.slug] }, 45_000)
      const id = isObject(started) ? str(started.op_id) : undefined
      if (!id) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
      this.operations.set(connector.slug, id)
      if (this.settle(connector, started, openOnce)) return
      await this.wait(connector, id, openOnce)
    } catch (error) {
      this.setConnecting(connector.slug, { kind: 'failed', message: describeConnectorError(error) })
    } finally {
      openOnce(null)
    }
  }

  /** Reads the app's row in an operation snapshot. Returns whether the connect is over; opens the page the first time one comes. */
  private settle(connector: Connector, snapshot: unknown, open: (url: string | null) => void): boolean {
    const rows = isObject(snapshot) && Array.isArray(snapshot.targets) ? snapshot.targets : null
    const target = rows?.map(parseTarget).find((item): item is ConnectionTarget => item?.name === connector.slug)
    if (!target) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
    switch (target.state) {
      case 'connected':
        this.finish(connector, 'connected')
        return true
      case 'failed':
      case 'expired':
      case 'skipped':
      case 'not_connected':
        this.finish(connector, target.state, target.detail)
        return true
      default:
        if (isObject(snapshot) && snapshot.settled === true) {
          this.finish(connector, 'not_connected')
          return true
        }
        if (target.connectURL && this.connecting.get(connector.slug)?.kind === 'starting') {
          this.setConnecting(connector.slug, { kind: 'waiting' })
          open(target.connectURL)
        }
        return false
    }
  }

  private async wait(connector: Connector, operation: string, open: (url: string | null) => void) {
    const params = { owner, profile: this.profile, op_id: operation }
    const deadline = Date.now() + 6 * 60_000
    let first = true
    while (this.operations.get(connector.slug) === operation && Date.now() < deadline) {
      if (!first) await sleep(this.pollIntervalMs)
      first = false
      const rpc = this.rpc()
      if (this.operations.get(connector.slug) !== operation) return
      if (!rpc) continue
      try {
        if (this.settle(connector, await rpc.request<unknown>('connectors.operation.status', params), open)) return
      } catch (error) {
        if (rpcCode(error) === 4004) {
          // Hermes let go of it; the list says how it ended.
          this.operations.delete(connector.slug)
          this.setConnecting(connector.slug, null)
          await this.refresh()
          return
        }
      }
    }
    if (this.operations.get(connector.slug) === operation) this.finish(connector, 'expired')
  }

  private finish(connector: Connector, state: TargetState, detail?: string) {
    this.operations.delete(connector.slug)
    if (state === 'connected') {
      this.connecting.delete(connector.slug)
      this.connectors = this.connectors.map((item) => (item.slug === connector.slug ? { ...item, isConnected: true, statusReason: undefined } : item))
      this.notice = `Connected ${connector.name}.`
      if (!this.isDemo) void this.refresh()
    } else if (state === 'skipped') {
      this.connecting.delete(connector.slug)
    } else if (state === 'expired' || state === 'not_connected') {
      this.connecting.set(connector.slug, { kind: 'failed', message: 'The sign-in wasn’t finished in time. Try again.' })
    } else {
      this.connecting.set(connector.slug, { kind: 'failed', message: detail ?? 'The sign-in didn’t finish. Try again.' })
    }
    this.changed()
  }

  /** Stops waiting for a connect here and on the gateway. */
  async cancelConnecting(connector: Connector) {
    this.setConnecting(connector.slug, null)
    const operation = this.operations.get(connector.slug)
    this.operations.delete(connector.slug)
    const rpc = this.rpc()
    if (!operation || !rpc) return
    const result = { targets: [{ name: connector.slug, status: 'skipped' }] }
    await rpc.request('connection.respond', { owner, profile: this.profile, op_id: operation, result }).catch(() => undefined)
  }

  /** Removes every account of `connector` from the Nous Portal. The Bot loses it everywhere. */
  async disconnect(connector: Connector) {
    this.notice = null
    this.problem = null
    this.disconnecting.add(connector.slug)
    this.changed()
    try {
      if (!this.isDemo) {
        const rpc = this.rpc()
        if (!rpc) return
        if (connector.accountIds.length === 0) {
          this.problem = `Couldn’t find the ${connector.name} account to remove. Try again.`
          await this.refresh()
          return
        }
        try {
          for (const id of connector.accountIds) await rpc.request('connectors.accounts.remove', { profile: this.profile, connection_id: id })
        } catch (error) {
          this.problem = `Couldn’t disconnect ${connector.name}: ${describeConnectorError(error)}`
          await this.refresh()
          return
        }
      }
      this.connectors = this.connectors.map((item) => (item.slug === connector.slug ? { ...item, isConnected: false, accountIds: [] } : item))
      this.notice = `Disconnected ${connector.name}.`
      if (!this.isDemo) await this.refresh()
    } finally {
      this.disconnecting.delete(connector.slug)
      this.changed()
    }
  }

  /** The demo's apps. */
  showDemo(connectors: Connector[]) {
    this.isDemo = true
    this.connectors = connectors
    this.phase = 'ready'
    this.changed()
  }

  private setConnecting(slug: string, connecting: Connecting | null) {
    if (connecting) this.connecting.set(slug, connecting)
    else this.connecting.delete(slug)
    this.changed()
  }
}

/** The catalog names every app on offer; the list says which are connected. Connected first. */
export function mergeConnectors(listed: unknown, catalog: unknown, accounts: unknown): Connector[] {
  const rows = new Map<string, { connected: boolean; reason?: string }>()
  for (const item of isObject(listed) && Array.isArray(listed.connectors) ? listed.connectors : []) {
    const slug = isObject(item) ? str(item.connector)?.toLowerCase() : undefined
    if (!slug || !isObject(item) || item.enabled === false) continue
    rows.set(slug, { connected: item.connected === true, reason: nonBlank(item.status_reason) })
  }
  const ids = new Map<string, string[]>()
  for (const item of isObject(accounts) && Array.isArray(accounts.accounts) ? accounts.accounts : []) {
    if (!isObject(item) || item.disabled === true) continue
    const slug = str(item.connector)?.toLowerCase()
    const id = str(item.connection_id)
    if (!slug || !id) continue
    ids.set(slug, [...(ids.get(slug) ?? []), id])
  }
  const entries: Array<{ slug: string; name: string; summary?: string }> = []
  for (const item of isObject(catalog) && Array.isArray(catalog.connectors) ? catalog.connectors : []) {
    const slug = isObject(item) ? str(item.slug)?.toLowerCase() : undefined
    if (!slug || !isObject(item)) continue
    entries.push({ slug, name: nonBlank(item.name) ?? targetTitle(slug), summary: nonBlank(item.description) })
  }
  for (const slug of rows.keys()) if (!entries.some((entry) => entry.slug === slug)) entries.push({ slug, name: targetTitle(slug) })
  return entries
    .map((entry) => ({
      ...entry,
      isConnected: rows.get(entry.slug)?.connected ?? false,
      statusReason: rows.get(entry.slug)?.reason,
      accountIds: ids.get(entry.slug) ?? []
    }))
    .sort((a, b) => (a.isConnected === b.isConnected ? (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) : a.isConnected ? -1 : 1))
}
