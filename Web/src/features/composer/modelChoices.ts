/**
 * Port of `ModelControls` (UsualUI/Thread/ModelControls.swift) and `ModelChoices`
 * (UsualUI/Thread/ModelPicker.swift): how a chat's model and thinking level read, and what the
 * model list shows for a search. Kept apart from the views so it can be tested.
 */
import type { ChatModel, ChatModelProvider, ReasoningLevel } from '@/model/chat/chatModel'
import { reasons } from '@/model/chat/chatModel'
import { modelName } from '@/model/chat/modelName'

/** A model ID as people say it (`modelName`): `x-ai/grok-5` reads "Grok 5", and one without a rule loses only its vendor folder. */
export function shortModel(name: string): string {
  return modelName(name)
}

const levelNames: Record<ReasoningLevel, string> = {
  none: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
  ultra: 'Ultra'
}

export function levelName(level: ReasoningLevel): string {
  return levelNames[level]
}

/** The chat's thinking level, or the provider's default when none is set. */
export function thinkingName(level: ReasoningLevel | undefined): string {
  return level ? levelNames[level] : 'Default thinking'
}

/** Whether `model` takes a thinking level; assumed when the catalogue doesn't say. */
export function takesReasoning(providers: readonly ChatModelProvider[], model: ChatModel): boolean {
  const provider = providers.find((item) => item.slug === model.provider)
  return provider ? reasons(provider, model.name) : true
}

export interface ModelGroup {
  provider: ChatModelProvider
  models: string[]
}

/** The chat's provider first, then the others, each narrowed by the search's words. */
export function modelGroups(providers: readonly ChatModelProvider[], current: ChatModel, query: string): ModelGroup[] {
  const words = query.toLowerCase().split(' ').filter(Boolean)
  const ordered = [...providers.filter((item) => item.slug === current.provider), ...providers.filter((item) => item.slug !== current.provider)]
  return ordered.flatMap((provider) => {
    // The chat's model may sit outside an aggregator's shortlist.
    const names = provider.slug === current.provider && !provider.models.includes(current.name) ? [current.name, ...provider.models] : provider.models
    const matching = names.filter((name) => {
      const haystack = `${name} ${modelName(name)} ${provider.name}`.toLowerCase()
      return words.every((word) => haystack.includes(word))
    })
    return matching.length === 0 ? [] : [{ provider, models: matching }]
  })
}

/** Whether `name` is the model the roster lists as the Bot's default. */
export function isBotDefault(details: { model?: string | null; provider?: string | null } | null | undefined, name: string, provider: string): boolean {
  if (!details?.model) return false
  return details.model === name && (details.provider ? details.provider === provider : true)
}

/** How full the context must be for the bar to turn amber and Compress to stand out. Hermes's own automatic threshold isn't reported, so the app doesn't name one. */
export const fillingPercent = 70

/** Whether the prompt cache is warm, and how long for, in words. */
export function promptCacheWords(warmUntil: number, now = Date.now()): string {
  if (warmUntil <= now) return 'Prompt cache cold: the next message costs full price'
  const minutes = Math.floor((warmUntil - now) / 60_000)
  if (minutes < 1) return 'Prompt cached for under a minute more'
  return `Prompt cached for ${minutes} more min`
}
