/**
 * Port of HermesKit/Setup/ModelSetup.swift and ModelSetup+Free.swift: what powers Hermes, the
 * default model, the provider accounts it's signed in to, the API keys it holds and your own
 * endpoints. Read and changed through the Webapp's own routes, the ones the official app's Models
 * and Keys settings use (`hermes_cli/web_routers/models.py`, `oauth.py`, `config_env.py`). Every
 * route is the gateway's main profile, the one the Webapp runs as.
 *
 * A saved key is never read back: `/api/env` gives only whether each is set (its preview isn't even
 * decoded), and `/api/env/reveal` isn't used. Signing in and saving keys are in `modelSetupChanges.ts`.
 */
import { describeError } from '@/gateway/errors'
import { type GatewayHTTP, GatewayHTTPFailure } from '@/gateway/http'
import { field, isObject, nonBlank, rows, str } from '@/gateway/json'
import type { RPC } from '@/gateway/rpc'
import type { ModelSwitch } from '@/model/chat/chatModel'
import { Observable } from '@/model/observable'
import { type ModelProvider, parseModelProvider } from '@/model/usage/planLimit'

export type ModelSetupPhase = { kind: 'loading' } | { kind: 'ready' } | { kind: 'unsupported' } | { kind: 'failed'; message: string }

/** A provider and one of its models. */
export interface ModelChoice {
  provider: string
  providerName: string
  model: string
}

/** How an account signs in: a code to enter on the provider's page, the provider's page, or only on the Hermes machine. */
export type AccountFlow = 'deviceCode' | 'browser' | 'elsewhere'

/** A provider Hermes signs in to with an account, rather than a key. */
export interface ModelAccount {
  id: string
  name: string
  flow: AccountFlow
  isSignedIn: boolean
  /** Hermes can sign it out from here. */
  canSignOut: boolean
  /** What signs in on the Hermes machine, for `elsewhere`. */
  command: string | null
  /** Nous's free trial: Hermes 1.0 says its anonymous guest is logged in, but it's no account of yours, so it isn't `isSignedIn`, and signing in to Nous replaces it. */
  isFreeTrial: boolean
}

/** Whether the page lists an account: anything signed in, and what the app can sign in to. */
export function isShownAccount(account: ModelAccount): boolean {
  return account.isSignedIn || account.isFreeTrial || account.flow !== 'elsewhere'
}

/** A provider that takes an API key. */
export interface ModelKey {
  /** The setting that holds it, such as `OPENROUTER_API_KEY`; also its ID. */
  name: string
  provider: string
  providerName: string
  isSet: boolean
  /** Where to get one. */
  page: string | null
}

/** An OpenAI-compatible server of your own. */
export interface ModelEndpoint {
  id: string
  name: string
  address: string
  model: string
  isInUse: boolean
}

/** A sign-in under way: starting, a code to enter at `page`, the page to finish at (it returns to the Hermes machine or shows a code to paste here), or why it failed. */
export type SignIn = { kind: 'starting' } | { kind: 'code'; code: string; page: string } | { kind: 'browser'; page: string } | { kind: 'failed'; message: string }

/** Nous's free model, which Hermes 1.0 runs with no account and no key (`free_tier.status`). */
export interface FreeModel {
  /** What Hermes calls the model: `nous/welcome`. */
  model: string
  /** What Hermes calls the route: "Nous · free tier". */
  label: string
  /** A quick check the Nous service wants done in a browser before it carries on. */
  check: string | null
}

/** The provider Hermes runs the free model under (Desktop's `NOUS_PROVIDER_ID`). */
export const freeModelProvider = 'nous'

/** The words for the free model's limits, as Desktop says them, with no number Hermes doesn't give. */
export const freeModelLimits = 'Free, with limits. Sign in to Nous for a bigger allowance.'

function webPage(value: unknown, schemes = ['https:', 'http:']): string | null {
  const text = str(value)
  if (!text) return null
  try {
    return schemes.includes(new URL(text).protocol) ? text : null
  } catch {
    return null
  }
}

/**
 * `free_tier.status`: offered only when there's a free identity that carries replies (`available`).
 * `enabled` alone means "can still be claimed here", which a remote app can't. Hermes claims it only
 * for its own Desktop app or `hermes setup` on its computer (`hermes_cli/welcome_trial.py`), so
 * Usual Bot offers it once it's claimed there; `free_tier.provision` isn't used.
 */
export function offeredFreeModel(status: unknown): FreeModel | null {
  if (field(status, 'available') !== true) return null
  // Desktop opens only a check that needs a person; an optional one is the service measuring.
  const challenge = field(status, 'challenge')
  const check = str(field(challenge, 'type')) === 'browser' && field(challenge, 'required') !== false ? webPage(field(challenge, 'url'), ['https:']) : null
  return { model: nonBlank(str(field(status, 'model'))) ?? 'nous/welcome', label: nonBlank(str(field(status, 'label'))) ?? 'Nous · free tier', check }
}

/** `GET /api/providers/oauth`. */
export function parseAccounts(value: unknown): ModelAccount[] {
  return rows(field(value, 'providers')).flatMap((row): ModelAccount[] => {
    const id = nonBlank(str(field(row, 'id')))
    if (!id) return []
    const flowName = str(field(row, 'flow'))
    const flow: AccountFlow = flowName === 'device_code' ? 'deviceCode' : flowName === 'pkce' ? 'browser' : 'elsewhere'
    const status = field(row, 'status')
    const loggedIn = field(status, 'logged_in') === true
    const freeTrial = loggedIn && field(status, 'free_tier') === true
    return [
      {
        id,
        name: nonBlank(str(field(row, 'name'))) ?? id,
        flow,
        isSignedIn: loggedIn && !freeTrial,
        canSignOut: field(row, 'disconnectable') === true,
        command: nonBlank(str(field(row, 'cli_command'))) ?? null,
        isFreeTrial: freeTrial
      }
    ]
  })
}

/** `GET /api/env`: each provider's main key, whether it's set, and nothing of its value. */
export function parseKeys(value: unknown): ModelKey[] {
  if (!isObject(value)) return []
  const keys = Object.entries(value).flatMap(([name, row]): ModelKey[] => {
    if (field(row, 'provider_primary') !== true || field(row, 'advanced') === true) return []
    const provider = nonBlank(str(field(row, 'provider')))
    if (!provider) return []
    return [{ name, provider, providerName: nonBlank(str(field(row, 'provider_label'))) ?? provider, isSet: field(row, 'is_set') === true, page: webPage(field(row, 'url')) }]
  })
  return keys.sort((a, b) => a.providerName.localeCompare(b.providerName, undefined, { numeric: true, sensitivity: 'base' }))
}

/** `GET /api/providers/custom-endpoints`. The key preview it carries is left alone. */
export function parseEndpoints(value: unknown): ModelEndpoint[] {
  return rows(field(value, 'endpoints')).flatMap((row): ModelEndpoint[] => {
    const id = nonBlank(str(field(row, 'id')))
    const address = nonBlank(str(field(row, 'base_url')))
    if (!id || !address) return []
    return [{ id, name: nonBlank(str(field(row, 'name'))) ?? id, address, model: str(field(row, 'model')) ?? '', isInUse: field(row, 'is_current') === true }]
  })
}

export function isMissingRoute(error: unknown): boolean {
  return error instanceof GatewayHTTPFailure && (error.status === 404 || error.status === 405)
}

/** Where the model reaches the gateway: its HTTP API and its socket, each null while it can't. */
export interface ModelSetupAccess {
  http(): GatewayHTTP | null
  rpc(): RPC | null
}

export class ModelSetup extends Observable {
  phase: ModelSetupPhase = { kind: 'loading' }
  /** The model new chats on the main Bot run on. */
  current: ModelChoice | null = null
  /** The providers Hermes can use now, with their models. */
  providers: ModelProvider[] = []
  /** Null when the gateway can't sign in to providers from here. */
  accounts: ModelAccount[] | null = null
  /** Null when the gateway can't take keys from here. */
  keys: ModelKey[] | null = null
  /** Whether the gateway checks a key before it's saved (`/api/providers/validate`). */
  checksKeys = false
  /** Null when the gateway doesn't list them. */
  endpoints: ModelEndpoint[] | null = null
  /** Hermes's reason it can't reply with the default model (`setup.runtime_check`). */
  notWorking: string | null = null
  /** The free model, when Hermes offers it. */
  freeModel: FreeModel | null = null
  /** Whether Hermes replies on the free model now (`setup.runtime_check`'s `free_tier_route`). */
  freeRoute = false
  signIns = new Map<string, SignIn>()
  /** Keys being checked, by name. */
  checking = new Set<string>()
  /** The last change, in words. */
  notice: string | null = null
  /** The last change that didn't go through, in words. */
  problem: string | null = null
  /** The demo keeps everything in memory, and opens no pages. */
  isDemo = false
  /** @internal Sign-in sessions the gateway is running, by account. */
  sessions = new Map<string, string>()
  private refreshing = false

  constructor(readonly access: ModelSetupAccess) {
    super()
  }

  /** The default as one line: "Nous Portal · Hermes-4-405B". */
  get summary(): string | null {
    const current = this.current
    if (!current) return null
    return current.model ? `${current.providerName} · ${current.model}` : current.providerName
  }

  /** The provider's name as Hermes shows it. */
  name(provider: string): string {
    return (
      this.providers.find((row) => row.slug === provider)?.name ??
      this.accounts?.find((account) => account.id === provider)?.name ??
      this.keys?.find((key) => key.provider === provider)?.providerName ??
      provider
    )
  }

  /** Whether new chats on the main Bot run on the free model. */
  get usesFreeModel(): boolean {
    const free = this.freeModel
    if (!free) return false
    return this.freeRoute || (this.current?.provider === freeModelProvider && this.current.model === free.model)
  }

  /** Hermes said it can't reply: "I'm new" asks how it should first. A Hermes without that check never does. */
  get needsModel(): boolean {
    return this.phase.kind === 'ready' && this.notWorking !== null
  }

  /** Reads everything again. Keeps what it showed if a part can't be read. */
  async refresh() {
    if (this.isDemo || this.refreshing) return
    const http = this.access.http()
    if (!http) return
    this.refreshing = true
    try {
      let info: unknown
      try {
        info = await http('/api/model/info')
      } catch (error) {
        if (error instanceof GatewayHTTPFailure && error.status === 404) this.phase = { kind: 'unsupported' }
        else if (this.phase.kind !== 'ready') this.phase = { kind: 'failed', message: describeError(error) }
        return
      }
      try {
        const options = await http('/api/model/options')
        this.providers = rows(field(options, 'providers'))
          .map(parseModelProvider)
          .filter((provider): provider is ModelProvider => provider !== null)
      } catch {
        // Keeps the providers it had.
      }
      this.accounts = await this.read(http, '/api/providers/oauth', this.accounts, parseAccounts)
      this.keys = await this.read(http, '/api/env', this.keys, parseKeys)
      this.endpoints = await this.read(http, '/api/providers/custom-endpoints', this.endpoints, parseEndpoints)
      // Older Hermes saves keys unchecked; the app then doesn't take them (`saveKey`).
      this.checksKeys = this.keys !== null
      const provider = str(field(info, 'provider')) ?? ''
      const model = str(field(info, 'model')) ?? ''
      this.current = provider === '' && model === '' ? null : { provider, providerName: this.name(provider), model }
      await this.checkRuntime()
      await this.readFreeModel()
      this.phase = { kind: 'ready' }
    } finally {
      this.refreshing = false
      this.changed()
    }
  }

  /** Asks Hermes whether the default model can reply. Silent on a gateway without the check. */
  async checkRuntime() {
    const rpc = this.access.rpc()
    if (!rpc) return
    let result: unknown
    try {
      result = await rpc.request('setup.runtime_check', {})
    } catch {
      return
    }
    this.notWorking = field(result, 'ok') === false ? (nonBlank(str(field(result, 'error'))) ?? 'Hermes has no model it can use.') : null
    this.freeRoute = field(result, 'free_tier_route') === true
    this.changed()
  }

  /** Asks Hermes whether it offers the free model. A Hermes without `free_tier.status` doesn't. */
  async readFreeModel() {
    const rpc = this.access.rpc()
    if (!rpc) return
    try {
      this.freeModel = offeredFreeModel(await rpc.request('free_tier.status', {}))
    } catch {
      this.freeModel = null
    }
  }

  /** Makes `choice` the main Bot's model, and so new Bots'. A pricier model asks first. */
  async setDefault(choice: ModelChoice, confirmed = false): Promise<ModelSwitch> {
    this.problem = null
    if (this.isDemo) {
      this.current = choice
      this.notice = `${choice.model} is now the default.`
      this.notWorking = null
      this.changed()
      return { kind: 'switched' }
    }
    const http = this.access.http()
    if (!http) return { kind: 'failed', message: 'You’re not connected to Hermes.' }
    try {
      const result = await http('/api/model/set', {
        method: 'POST',
        body: { scope: 'main', provider: choice.provider, model: choice.model, confirm_expensive_model: confirmed }
      })
      if (field(result, 'confirm_required') === true) {
        return { kind: 'needsConfirmation', message: nonBlank(str(field(result, 'confirm_message'))) ?? `${choice.model} costs more than the model Hermes uses now.` }
      }
      if (field(result, 'ok') === false) return { kind: 'failed', message: nonBlank(str(field(result, 'error'))) ?? 'Hermes didn’t change it.' }
      this.current = choice
      this.notice = `${choice.model} is now the default.`
      this.changed()
      await this.checkRuntime()
      return { kind: 'switched' }
    } catch (error) {
      return { kind: 'failed', message: describeError(error) }
    }
  }

  /** Makes the free model the main Bot's, and so new Bots', the way Desktop's picker does. */
  async useFreeModel(): Promise<ModelSwitch> {
    const free = this.freeModel
    if (!free) return { kind: 'failed', message: 'Hermes doesn’t offer the free model now.' }
    const result = await this.setDefault({ provider: freeModelProvider, providerName: free.label, model: free.model }, true)
    if (result.kind === 'switched') {
      this.notice = 'The free model is now the default.'
      this.changed()
    }
    return result
  }

  /** Tells the views: for the sign-in and key changes beside this file. */
  update() {
    this.changed()
  }

  setProblem(problem: string | null) {
    this.problem = problem
    this.changed()
  }

  /** One part of the page: null when the gateway lacks the route, the old value when it fails. */
  private async read<T>(http: GatewayHTTP, path: string, old: T | null, parse: (value: unknown) => T): Promise<T | null> {
    try {
      return parse(await http(path))
    } catch (error) {
      if (error instanceof GatewayHTTPFailure && error.status === 404) return null
      return old
    }
  }
}

const setups = new WeakMap<object, ModelSetup>()

/** The gateway's Models and keys, made when first asked for and kept while the gateway is in use. */
export function modelSetup(gateway: { http: GatewayHTTP | null; onlineLink: RPC | null }): ModelSetup {
  let setup = setups.get(gateway)
  if (!setup) {
    setup = new ModelSetup({ http: () => gateway.http, rpc: () => gateway.onlineLink })
    setups.set(gateway, setup)
  }
  return setup
}
