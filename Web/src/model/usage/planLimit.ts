/**
 * One of a subscription's usage limits, as the gateway reports it with the model catalog
 * (`model.options`, `providers[].usage.windows`): Claude's 5-hour and weekly limits, say. Hermes
 * asks the provider for them and keeps them a while, so they can be a few minutes old; it leaves
 * them out when it has none, as with an API key, which has no such limits.
 */
import { isObject, isoDate, nonBlank, str } from '@/model/routines/routine'

export interface PlanLimit {
  /** Hermes's name for it: "Current session", "Current week", "Opus week". */
  label: string
  usedPercent: number
  /** Milliseconds since 1970. */
  resetsAt?: number
  /** `account`: running out stops every model on the login. `model`: it caps one model family ("Opus week"); other models keep working. */
  scope: 'account' | 'model'
}

export function parsePlanLimit(json: unknown): PlanLimit | null {
  if (!isObject(json)) return null
  const label = nonBlank(json.label)
  if (!label || typeof json.used_percent !== 'number') return null
  return { label, usedPercent: json.used_percent, resetsAt: isoDate(json.resets_at), scope: json.scope === 'model' ? 'model' : 'account' }
}

export const isUsedUp = (limit: PlanLimit) => limit.usedPercent >= 100

/** Whether this limit stops `model`: an account limit stops every model, a model limit only the family it names ("Opus week" stops `claude-opus-5-5`). */
export function limitApplies(limit: PlanLimit, model: string | null | undefined): boolean {
  if (limit.scope !== 'model') return true
  const family = limit.label.split(' ')[0]?.toLowerCase()
  if (!model || !family) return false
  return model.toLowerCase().includes(family)
}

/** The limit in a sentence: "5-hour", "weekly", "weekly Opus". Hermes's own label otherwise. */
export function limitName(limit: PlanLimit): string {
  if (limit.label === 'Current session') return '5-hour'
  if (limit.label === 'Current week') return 'weekly'
  if (limit.label.endsWith(' week')) return `weekly ${limit.label.slice(0, -' week'.length)}`
  return limit.label.toLowerCase()
}

/** From how full a limit is, the app warns: at 90%, again at 95%, and when it's used up. */
const warningBands = [90, 95, 100]

/** The highest warning band this limit has reached, if any. */
export function limitBand(limit: PlanLimit): number | null {
  return [...warningBands].reverse().find((band) => limit.usedPercent >= band) ?? null
}

/** A model provider in the gateway's catalog, as far as limits need it. */
export interface ModelProvider {
  /** What `config.set` takes after `--provider`. */
  slug: string
  name: string
  /** The models to offer: an aggregator's shortlist when it has one, else all of them. */
  models: string[]
  /** The login's subscription limits, when the gateway has them (`usage.windows`). */
  limits: PlanLimit[]
}

/** Model IDs are plain strings on current gateways and `{id, name}` objects on older ones. */
const modelIds = (value: unknown): string[] =>
  Array.isArray(value) ? value.flatMap((entry) => (typeof entry === 'string' ? [entry] : isObject(entry) && typeof entry.id === 'string' ? [entry.id] : [])) : []

export function parseModelProvider(row: unknown): ModelProvider | null {
  if (!isObject(row)) return null
  const slug = nonBlank(row.slug)
  const all = modelIds(row.models)
  const featured = modelIds(row.featured_models)
  if (!slug || all.length === 0) return null
  const usage = isObject(row.usage) ? row.usage : {}
  const windows = Array.isArray(usage.windows) ? usage.windows : []
  return {
    slug,
    name: nonBlank(row.name) ?? slug,
    models: featured.length === 0 ? all : featured,
    limits: windows.map(parsePlanLimit).filter((limit): limit is PlanLimit => limit !== null)
  }
}

/** A limit worth warning about for one provider: the fullest one at 90% or more. */
export interface PlanLimitWarning {
  /** The provider's name, as the gateway's catalog gives it ("Anthropic"). */
  provider: string
  limit: PlanLimit
  /** Dismissing hides this warning until the next band or the limit resets. */
  dismissKey: string
}

/** The fullest limit in `provider`'s limits that stops `model` and has reached a warning band. */
export function planLimitWarning(provider: ModelProvider, model: string | null | undefined): PlanLimitWarning | null {
  const reached = provider.limits.filter((limit) => limitApplies(limit, model) && limitBand(limit) !== null)
  const limit = reached.reduce<PlanLimit | null>((fullest, item) => (fullest === null || item.usedPercent > fullest.usedPercent ? item : fullest), null)
  const band = limit ? limitBand(limit) : null
  if (!limit || band === null) return null
  const reset = limit.resetsAt === undefined ? '-' : String(Math.floor(limit.resetsAt / 1000))
  return { provider: provider.name, limit, dismissKey: `${provider.slug}|${limit.label}|${band}|${reset}` }
}

/** The warning for a chat, from its catalog (`model.options`): the provider it runs on and its model. */
export function chatPlanLimitWarning(providers: ModelProvider[], providerSlug: string | null | undefined, model: string | null | undefined): PlanLimitWarning | null {
  const provider = providers.find((item) => item.slug === providerSlug)
  return provider ? planLimitWarning(provider, model) : null
}

const andList = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })

/** "at 15:59" today, "Mon 07:59" after. */
function resetText(limit: PlanLimit, now: number): string | null {
  if (limit.resetsAt === undefined || limit.resetsAt <= now) return null
  const reset = new Date(limit.resetsAt)
  const time = reset.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (reset.toDateString() === new Date(now).toDateString()) return `at ${time}`
  return reset.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
}

/** Where the warning shows: whether Switch Model is beside it, and whether a fallback model answers the running reply. */
export interface LimitPlace {
  switchable: boolean
  onFallback?: boolean
}

/**
 * "You've used 91% of Anthropic's weekly limit. It resets Mon 07:59." A used-up limit says what to do
 * only where Switch Model isn't beside it. While a fallback model answers the reply running, it says
 * so in place of when the Bot can reply.
 */
export function chatWarningText(warning: PlanLimitWarning, agentName: string, now = Date.now(), { switchable, onFallback = false }: LimitPlace = { switchable: false }): string {
  const limit = `${warning.provider}’s ${limitName(warning.limit)}`
  const reset = resetText(warning.limit, now)
  if (!isUsedUp(warning.limit)) {
    const percent = Math.min(99, Math.floor(warning.limit.usedPercent))
    return reset ? `You’ve used ${percent}% of ${limit} limit. It resets ${reset}.` : `You’ve used ${percent}% of ${limit} limit.`
  }
  const used = `${limit} limit is used up.`
  const orSwitch = switchable ? '' : ' Or switch its model.'
  if (onFallback) return `${used} ${agentName} is replying on a fallback model.${orSwitch}`
  if (reset) return `${used} ${agentName} can reply again ${reset}.${orSwitch}`
  // A fallback model may still answer, so it doesn't say the Bot can't.
  return switchable ? used : `${used} Switch ${agentName} to another model.`
}

/** "You've used 91% of Anthropic's weekly limit, which Forge and Atlas run on. It resets Mon 07:59." */
export function roomWarningText(warning: PlanLimitWarning, members: string[], now = Date.now()): string {
  const limit = `${warning.provider}’s ${limitName(warning.limit)}`
  const names = andList.format(members)
  const reset = resetText(warning.limit, now)
  if (!isUsedUp(warning.limit)) {
    const percent = Math.min(99, Math.floor(warning.limit.usedPercent))
    const used = `You’ve used ${percent}% of ${limit} limit, which ${names} ${members.length === 1 ? 'runs' : 'run'} on.`
    return reset ? `${used} It resets ${reset}.` : used
  }
  return reset ? `${limit} limit is used up, so ${names} can’t reply until ${reset}.` : `${limit} limit is used up, so ${names} can’t reply.`
}

/** The most Bots a card names. */
const mostNamed = 3

/** The same on a card for the whole gateway: "91% of weekly limit used", and under it whose it is, who it stops and when it resets. */
export function limitCardWords(warning: PlanLimitWarning, members: string[], now = Date.now()): { title: string; detail: string } {
  const reset = resetText(warning.limit, now)
  const names = andList.format(members.length > mostNamed ? [...members.slice(0, mostNamed - 1), `${members.length - mostNamed + 1} more`] : members)
  if (isUsedUp(warning.limit)) return { title: `${warning.provider}’s ${limitName(warning.limit)} limit is used up`, detail: reset ? `${names} can reply again ${reset}.` : `${names} can’t reply.` }
  const percent = Math.min(99, Math.floor(warning.limit.usedPercent))
  return { title: `${percent}% of ${limitName(warning.limit)} limit used`, detail: `${warning.provider}, for ${names}.${reset ? ` Resets ${reset}.` : ''}` }
}

/** Model and provider of a `model.options` answer, as a chat or a Bot's default runs on. */
export function parseModelOptions(result: unknown): { providers: ModelProvider[]; provider?: string; model?: string } {
  const value = isObject(result) ? result : {}
  const providers = Array.isArray(value.providers) ? value.providers.map(parseModelProvider).filter((item): item is ModelProvider => item !== null) : []
  return { providers, provider: str(value.provider), model: str(value.model) }
}
