/**
 * Port of HermesKit/Chat/ChatModel.swift's values and ChatThread+Usage.swift's `ChatUsage` and
 * `PromptCache`. `ModelProvider`'s limits are the usage port's (`model/usage/planLimit.ts`); a chat
 * adds which models can't take a reasoning level.
 */
import { field, int, isObject, nonBlank, num, str } from '@/gateway/json'
import { type ModelProvider, parseModelProvider } from '@/model/usage/planLimit'

/** How hard the Bot thinks before answering: Hermes's levels, lowest first, and off (`none`). */
export const reasoningLevels = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as const
export type ReasoningLevel = (typeof reasoningLevels)[number]

export function parseReasoning(value: unknown): ReasoningLevel | undefined {
  return typeof value === 'string' && (reasoningLevels as readonly string[]).includes(value) ? (value as ReasoningLevel) : undefined
}

/**
 * What Hermes sends for `level` on a model that takes only `allowed`, so the page shows and sends the
 * same: the level itself when allowed, else the nearest weaker one, else the weakest. Off never
 * stands in for a level (`agent/reasoning_effort.py`, `clamp_effort`).
 */
export function nearestLevel(level: ReasoningLevel, allowed: readonly ReasoningLevel[]): ReasoningLevel {
  if (allowed.length === 0 || allowed.includes(level)) return level
  const rank = (item: ReasoningLevel) => reasoningLevels.indexOf(item)
  const levels = allowed.filter((item) => item !== 'none').sort((lhs, rhs) => rank(lhs) - rank(rhs))
  return levels.filter((item) => rank(item) < rank(level)).pop() ?? levels[0] ?? level
}

/** The model a chat runs on and how hard it thinks, as the gateway reports it (`session.info`). */
export interface ChatModel {
  name: string
  provider: string
  /** Absent while the gateway hasn't said, or when the chat uses the provider's default. */
  reasoning?: ReasoningLevel
}

/** From a `session.info` payload, or the `info` a resume or create returns. */
export function parseChatModel(info: unknown): ChatModel | null {
  const name = nonBlank(str(field(info, 'model')))
  if (name === undefined) return null
  return { name, provider: str(field(info, 'provider')) ?? '', reasoning: parseReasoning(field(info, 'reasoning_effort')) }
}

/** A provider in the gateway's catalog, with the models whose entry says they can't take a reasoning level. */
export interface ChatModelProvider extends ModelProvider {
  withoutReasoning: string[]
  /** The levels a model declares it takes (Hermes 1.0's `reasoning_efforts`); absent means all. */
  declaredLevels?: Record<string, ReasoningLevel[]>
  /** Models that always think, so Off isn't offered (`can_disable_reasoning: false`). */
  withoutOff?: string[]
}

export function parseChatModelProvider(row: unknown): ChatModelProvider | null {
  const provider = parseModelProvider(row)
  if (!provider) return null
  const capabilities = field(row, 'capabilities')
  const without: string[] = []
  const declared: Record<string, ReasoningLevel[]> = {}
  const withoutOff: string[] = []
  if (isObject(capabilities)) {
    for (const [model, entry] of Object.entries(capabilities)) {
      if (field(entry, 'reasoning') === false) without.push(model)
      if (field(entry, 'can_disable_reasoning') === false) withoutOff.push(model)
      // Off is governed by `can_disable_reasoning`; a list naming no known level means all.
      const listed = field(entry, 'reasoning_efforts')
      const levels = Array.isArray(listed) ? listed.flatMap((value) => parseReasoning(typeof value === 'string' ? value.toLowerCase() : value) ?? []).filter((level) => level !== 'none') : []
      if (levels.length > 0) declared[model] = levels
    }
  }
  return { ...provider, withoutReasoning: without, declaredLevels: declared, withoutOff }
}

/** The thinking levels `model` takes, lowest first: every level unless its catalog entry narrows them, as Hermes's own menu and `/reasoning` do. */
export function levelsFor(provider: ChatModelProvider, model: string): ReasoningLevel[] {
  const declared = provider.declaredLevels?.[model]
  return reasoningLevels.filter((level) => (level === 'none' ? !(provider.withoutOff ?? []).includes(model) : (declared?.includes(level) ?? true)))
}

/** The thinking levels the chat's model takes, from the catalog; every level until it has loaded. */
export function modelLevels(providers: readonly ChatModelProvider[], model: ChatModel): ReasoningLevel[] {
  const provider = providers.find((item) => item.slug === model.provider)
  return provider ? levelsFor(provider, model.name) : [...reasoningLevels]
}

/** The chat's thinking level as the model takes it: a saved level it doesn't take reads as the one Hermes sends instead. */
export function shownReasoning(providers: readonly ChatModelProvider[], model: ChatModel): ReasoningLevel | undefined {
  return model.reasoning === undefined ? undefined : nearestLevel(model.reasoning, modelLevels(providers, model))
}

/** Whether `model` takes a reasoning level. Hermes assumes so when its catalog is silent. */
export function reasons(provider: ChatModelProvider, model: string): boolean {
  return !provider.withoutReasoning.includes(model)
}

/** What came of asking to switch a chat's model. */
export type ModelSwitch =
  /** The chat runs on it now. */
  | { kind: 'switched' }
  /** A reply is being written; the switch happens when the next message starts. */
  | { kind: 'next' }
  /** The gateway wants a yes first (an expensive model, say); ask again with `confirmed`. */
  | { kind: 'needsConfirmation'; message: string }
  | { kind: 'failed'; message: string }

/** How much of the model's context a chat fills, and the tokens it has used (`session.usage`, and with every reply). Hermes keeps no cost for a chat. */
export interface ChatUsage {
  /** `null` before the first reply tells the gateway how full the context is. */
  context: { used: number; max: number; percent: number; estimated: boolean } | null
  input: number
  output: number
  calls: number
  compressions: number
}

export function parseChatUsage(json: unknown): ChatUsage | null {
  if (!isObject(json)) return null
  const count = (key: string) => int(json[key]) ?? 0
  const max = count('context_max')
  return {
    context: max > 0 ? { used: count('context_used'), max, percent: count('context_percent'), estimated: json.context_estimated === true } : null,
    input: count('input'),
    output: count('output'),
    calls: count('calls'),
    compressions: count('compressions')
  }
}

/**
 * Whether the provider still has this chat's prompt cached, so the next message reads it cheaply,
 * and until when (Hermes 0.23.6 and later). In the past once it's cold: Hermes says `0` when a model
 * switch or a compaction emptied it.
 */
export interface PromptCache {
  /** ms since 1970. */
  warmUntil: number
}

export function isWarm(cache: PromptCache, now = Date.now()): boolean {
  return cache.warmUntil > now
}

/**
 * The cache's time left wherever Hermes put it in `payload`: a live agent's usage says
 * `cache_warm_until`, while a chat with no agent since a restart, and the keep-alive frames, say
 * `prompt_cache_warm_until`. Leaving the field out means it doesn't know, which isn't "cold".
 */
export function reportedPromptCache(payload: unknown): PromptCache | null {
  for (const container of [field(payload, 'usage'), payload]) {
    for (const key of ['cache_warm_until', 'prompt_cache_warm_until']) {
      const seconds = num(field(container, key))
      if (seconds !== undefined && seconds >= 0) return { warmUntil: seconds * 1000 }
    }
  }
  return null
}

/** `12.3k`, `1.2M`: token counts for people. */
export function tokens(count: number): string {
  const short = (value: number) => (Math.round(value * 10) / 10).toString()
  if (count < 1_000) return `${count}`
  if (count < 1_000_000) return `${short(count / 1_000)}k`
  return `${short(count / 1_000_000)}M`
}
