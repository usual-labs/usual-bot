/**
 * Port of HermesKit/Apps/MCPServerList.swift.
 *
 * One Bot's MCP servers, from the gateway's MCP routes: listed, switched, added, tested, signed in
 * (mcpSignIn.ts) and removed there. Every call names the profile. What you type for a server (a
 * token, an API key) goes to the gateway in the request and isn't kept here.
 */
import { describeError } from '@/gateway/errors'
import { type MCPCatalogEntry, type MCPServer, type MCPServerDraft, type MCPTool, draftBody, draftHasSecret, draftIsComplete, isFromPlugin, parseCatalogEntry, parseServer, parseTools, scrubSecrets } from '@/model/apps/mcpServer'
import { isReachableByName, type MCPToolFilter } from '@/model/apps/mcpTools'
import { isStatus } from '@/model/profile/http'
import { Observable } from '@/model/observable'
import { escapePart, type HTTPSource, profilePath, type RPCSource } from '@/model/profile/http'
import { isObject } from '@/model/routines/routine'

export type AppsPhase = 'loading' | 'ready' | 'failed'

/** The last connection test of a server. `failed` says what went wrong, as a sentence to show. */
export type ServerCheck = { kind: 'running' } | { kind: 'passed'; tools: MCPTool[] } | { kind: 'failed'; message: string }

/** A sign-in under way (`waiting`: the provider's page is open in the browser), or why the last one didn't finish. */
export type ServerSignIn = { kind: 'starting' } | { kind: 'waiting' } | { kind: 'failed'; message: string }

export interface MCPServerListOptions {
  http: HTTPSource
  rpc: RPCSource
  /** The Bot's open chat, which changes can be applied to. */
  sessionId: () => string | null
  /** A token or key would cross the network unencrypted (`isUnencrypted`). */
  isUnencrypted: () => boolean
  pollIntervalMs?: number
}

export class MCPServerList extends Observable {
  readonly profile: string
  servers: MCPServer[] = []
  phase: AppsPhase = 'loading'
  failure: string | null = null
  catalog: MCPCatalogEntry[] = []
  catalogPhase: AppsPhase = 'loading'
  catalogFailure: string | null = null
  /** Hermes 1.0 dropped its catalog: the list comes back empty and installing answers 410. */
  catalogRemoved = false
  /** Whether Hermes takes per-tool switches (`PUT …/tools`, mcpTools.ts); `null` until asked. */
  canSwitchTools: boolean | null = null
  checks = new Map<string, ServerCheck>()
  signIns = new Map<string, ServerSignIn>()
  /** Something changed that running chats don't have yet. */
  needsApply = false
  /** What just happened, when it's worth saying. */
  notice: string | null = null
  /** The last action that didn't go through, with anything you typed taken out. */
  problem: string | null = null
  /** The demo applies changes without a gateway. */
  isDemo = false

  /** @internal Sign-in flows under way, by server (mcpSignIn.ts). */
  readonly flows = new Map<string, string>()
  /** @internal */
  readonly options: Required<MCPServerListOptions>
  private refreshing = false

  constructor(profile: string, options: MCPServerListOptions) {
    super()
    this.profile = profile
    this.options = { pollIntervalMs: 2000, ...options }
  }

  /** A token or key would cross the network unencrypted, so it needs your say-so each time. */
  get isUnencrypted(): boolean {
    return this.options.isUnencrypted()
  }

  /** Whether the Bot has a chat open that changes can be applied to now. */
  get canApplyNow(): boolean {
    return this.isDemo || (this.options.sessionId() !== null && this.options.rpc() !== null)
  }

  server(name: string): MCPServer | null {
    return this.servers.find((server) => server.name === name) ?? null
  }

  /** @internal Tells views something changed, for mcpSignIn.ts. */
  notify() {
    this.changed()
  }

  /** @internal */
  path(route: string): string {
    return profilePath(route, this.profile)
  }

  /** Reloads the list. Keeps showing the old one if the reload fails. */
  async refresh() {
    const http = this.options.http()
    if (this.refreshing || !http) return
    this.refreshing = true
    try {
      const listing = await http<unknown>(this.path('/api/mcp/servers'))
      if (!isObject(listing) || !Array.isArray(listing.servers)) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
      const loaded = listing.servers.map(parseServer).filter((server): server is MCPServer => server !== null)
      if (JSON.stringify(loaded) !== JSON.stringify(this.servers)) this.servers = loaded
      this.phase = 'ready'
      this.failure = null
    } catch (error) {
      if (this.phase !== 'ready') {
        this.phase = 'failed'
        this.failure = describeError(error)
      }
    } finally {
      this.refreshing = false
      this.changed()
    }
  }

  /** Turns a server on or off. The switch moves at once and moves back if the gateway refuses. */
  async setEnabled(enabled: boolean, server: MCPServer) {
    const http = this.options.http()
    if (isFromPlugin(server) || !this.server(server.name) || !http) return
    this.clearMessages()
    this.setServerEnabled(server.name, enabled)
    try {
      await http(this.path(`/api/mcp/servers/${escapePart(server.name)}/enabled`), { method: 'PUT', body: { enabled, profile: this.profile } })
      this.needsApply = true
    } catch (error) {
      this.setServerEnabled(server.name, !enabled)
      this.problem = `Couldn’t turn ${enabled ? 'on' : 'off'} “${server.name}”: ${describeError(error)}`
    }
    this.changed()
  }

  /**
   * Adds a server you describe. Returns whether it was added; if not, `problem` says why and the
   * caller keeps the form. On an unencrypted address a token goes out only with `allowingUnencrypted`.
   */
  async add(draft: MCPServerDraft, allowingUnencrypted = false): Promise<boolean> {
    const http = this.options.http()
    if (!draftIsComplete(draft) || (!allowingUnencrypted && draftHasSecret(draft) && this.isUnencrypted) || !http) return false
    this.clearMessages()
    const body = draftBody(draft, this.profile)
    try {
      await http(this.path('/api/mcp/servers'), { method: 'POST', body })
      this.needsApply = true
      await this.refresh()
      return true
    } catch (error) {
      this.problem = `Couldn’t add “${String(body.name)}”: ${scrubSecrets(describeError(error), [draft.token])}`
      this.changed()
      return false
    }
  }

  /** Removes a server from the profile for good. */
  async remove(server: MCPServer): Promise<boolean> {
    const http = this.options.http()
    if (isFromPlugin(server) || !http) return false
    this.clearMessages()
    try {
      await http(this.path(`/api/mcp/servers/${escapePart(server.name)}`), { method: 'DELETE' })
      this.servers = this.servers.filter((item) => item.name !== server.name)
      this.checks.delete(server.name)
      this.needsApply = true
      return true
    } catch (error) {
      this.problem = `Couldn’t remove “${server.name}”: ${describeError(error)}`
      return false
    } finally {
      this.changed()
    }
  }

  /** Connects to a server on the gateway, lists its tools and disconnects. */
  async test(server: MCPServer) {
    const http = this.options.http()
    if (!isReachableByName(server)) return this.setCheck(server.name, { kind: 'failed', message: 'Hermes can’t test an app with “/” in its name from here.' })
    if (!http) return
    this.setCheck(server.name, { kind: 'running' })
    try {
      // A program the gateway has to fetch first can take a while to answer.
      const result = await http<unknown>(this.path(`/api/mcp/servers/${escapePart(server.name)}/test`), { method: 'POST' })
      const reply = isObject(result) ? result : {}
      const error = typeof reply.error === 'string' ? reply.error : null
      if (reply.ok === true) this.setCheck(server.name, { kind: 'passed', tools: parseTools(reply.tools) })
      else if (error?.startsWith('OAuth authentication required')) this.setCheck(server.name, { kind: 'failed', message: 'Sign in first, then test again.' })
      else this.setCheck(server.name, { kind: 'failed', message: `It didn’t connect: ${error ?? 'no reason given'}` })
    } catch (error) {
      this.setCheck(server.name, { kind: 'failed', message: `Couldn’t test it: ${describeError(error)}` })
    }
  }

  /** Loads Hermes's catalog, marking what's already added. */
  async loadCatalog() {
    const http = this.options.http()
    if (!http) return
    try {
      const listing = await http<unknown>(this.path('/api/mcp/catalog'))
      if (!isObject(listing) || !Array.isArray(listing.entries)) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
      this.catalog = listing.entries.map(parseCatalogEntry).filter((entry): entry is MCPCatalogEntry => entry !== null)
      // 1.0 keeps the route for old clients and always answers an empty list.
      this.catalogRemoved = this.catalog.length === 0
      this.catalogPhase = 'ready'
    } catch (error) {
      if (this.catalogPhase !== 'ready') {
        this.catalogPhase = 'failed'
        this.catalogFailure = describeError(error)
      }
    }
    this.changed()
  }

  /**
   * Adds a catalog server with the values it asks for, switched on. Returns whether the gateway took
   * it; if not, `problem` says why and the caller keeps the form. On an unencrypted address the
   * values go out only with `allowingUnencrypted`.
   */
  async install(entry: MCPCatalogEntry, values: Record<string, string>, allowingUnencrypted = false): Promise<boolean> {
    const env = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ''))
    const http = this.options.http()
    if ((!allowingUnencrypted && Object.keys(env).length > 0 && this.isUnencrypted) || !http) return false
    this.clearMessages()
    try {
      const reply = await http<unknown>(this.path('/api/mcp/catalog/install'), {
        method: 'POST',
        body: { name: entry.name, env, enable: true, profile: this.profile }
      })
      this.needsApply = true
      if (isObject(reply) && reply.background === true) {
        this.notice = `The gateway is fetching “${entry.name}”. It shows here when it’s ready.`
        this.changed()
        void this.waitForInstall(entry.name)
      } else {
        await this.refresh()
      }
      await this.loadCatalog()
      return true
    } catch (error) {
      if (isStatus(error, 410)) {
        this.catalogRemoved = true
        this.problem = `Hermes no longer has a catalog. Add “${entry.name}” under Custom.`
      } else {
        this.problem = `Couldn’t add “${entry.name}”: ${scrubSecrets(describeError(error), Object.values(env))}`
      }
      this.changed()
      return false
    }
  }

  /**
   * Brings this profile's running chats up to date with its servers, through the Bot's open chat.
   * Hermes reloads the servers and the next reply costs more, since the conversation is sent again in full.
   */
  async applyNow() {
    this.clearMessages()
    if (this.isDemo) {
      this.needsApply = false
      this.notice = 'Applied. The chat uses these apps from its next message.'
      this.changed()
      return
    }
    const sessionId = this.options.sessionId()
    const rpc = this.options.rpc()
    if (!sessionId || !rpc) {
      this.problem = 'Open a chat with this Bot first, then apply.'
      this.changed()
      return
    }
    try {
      // Never `always`: that would switch off Hermes's own cost warning for good.
      const result = await rpc.request<unknown>('reload.mcp', { session_id: sessionId, profile: this.profile, confirm: true }, 120_000)
      const reply = isObject(result) ? result : {}
      if (reply.status !== 'reloaded') {
        this.problem = typeof reply.message === 'string' ? reply.message : 'The gateway didn’t apply the changes.'
      } else {
        this.needsApply = false
        const missing = Array.isArray(reply.unavailable) ? reply.unavailable.filter((name): name is string => typeof name === 'string') : []
        this.notice =
          missing.length === 0 ? 'Applied. The chat uses these apps from its next message.' : `Applied, but these didn’t connect: ${missing.join(', ')}.`
      }
    } catch (error) {
      this.problem = `Couldn’t apply the changes: ${describeError(error)}`
    }
    this.changed()
  }

  /** Keeps reloading for a few minutes until a server being fetched appears. */
  private async waitForInstall(name: string) {
    for (let attempt = 0; attempt < 36; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, this.options.pollIntervalMs * 2.5))
      await this.refresh()
      if (this.server(name)) {
        if (this.notice?.includes(name)) this.notice = null
        this.changed()
        return
      }
    }
    this.notice = null
    this.problem = `“${name}” didn’t show up. The gateway may still be fetching it, or it failed there.`
    this.changed()
  }

  /** Clears the notice and problem, say when a sheet opens. */
  clearMessages() {
    if (this.problem === null && this.notice === null) return
    this.problem = null
    this.notice = null
    this.changed()
  }

  /** @internal */
  setCheck(name: string, check: ServerCheck | null) {
    if (check) this.checks.set(name, check)
    else this.checks.delete(name)
    this.changed()
  }

  /** @internal */
  setSignIn(name: string, signIn: ServerSignIn | null) {
    if (signIn) this.signIns.set(name, signIn)
    else this.signIns.delete(name)
    this.changed()
  }

  /** @internal For mcpTools.ts. */
  setCanSwitchTools(can: boolean) {
    this.canSwitchTools = can
    this.changed()
  }

  /** @internal For mcpTools.ts. */
  setToolFilter(name: string, toolFilter: MCPToolFilter | undefined) {
    this.servers = this.servers.map((item) => (item.name === name ? { ...item, toolFilter } : item))
    this.changed()
  }

  private setServerEnabled(name: string, enabled: boolean) {
    this.servers = this.servers.map((item) => (item.name === name ? { ...item, enabled } : item))
    this.changed()
  }
}

/** A server's state in a few words, shared by its row and its sheet. */
export function serverStatus(list: MCPServerList, server: MCPServer): { words: string | null; isProblem: boolean } {
  const signIn = list.signIns.get(server.name)
  const check = list.checks.get(server.name)
  const isProblem = signIn?.kind === 'failed' || (server.enabled && check?.kind === 'failed')
  if (signIn) return { words: signIn.kind === 'failed' ? 'Sign-in didn’t finish' : 'Signing in…', isProblem }
  if (!server.enabled) return { words: 'Off', isProblem }
  if (!check) return { words: null, isProblem }
  if (check.kind === 'running') return { words: 'Testing…', isProblem }
  if (check.kind === 'passed') return { words: check.tools.length === 1 ? '1 tool' : `${check.tools.length} tools`, isProblem }
  return { words: 'Didn’t connect', isProblem }
}
