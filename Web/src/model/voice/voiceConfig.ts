/**
 * Port of HermesKit/Voice/AllBotsVoice+Config.swift: a profile's gateway voice and speech-to-text, as
 * its `config.yaml` holds them. Hermes's `config_defaults.py`: absent `tts.provider` is Edge, each
 * provider's absent voice is that provider's default, and unset `stt.provider` is Automatic.
 */
export interface VoiceConfig {
  provider: string | null
  voices: Record<string, string>
  stt: string | null
}

/** The gateway voice a Bot speaks with, after absent keys take Hermes's defaults. */
export interface Spoken {
  provider: string
  voice: string
}

/** A Bot's `stt.provider`; `null` is Automatic: Nous if signed in, else local Whisper. */
export type DictationProvider = string | null

type Json = Record<string, unknown>
const object = (value: unknown): Json | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null)
const nonBlank = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)

export function voiceField(provider: string): 'voice' | 'voice_id' {
  return ['elevenlabs', 'xai', 'mistral', 'minimax'].includes(provider) ? 'voice_id' : 'voice'
}

export function parseVoiceConfig(config: unknown): VoiceConfig {
  const tts = object(object(config)?.tts)
  const voices: Record<string, string> = {}
  for (const [name, value] of Object.entries(tts ?? {})) {
    if (name === 'provider' || name === 'keep_warm_seconds' || name === 'streaming') continue
    const voice = object(value)?.[voiceField(name)]
    if (typeof voice === 'string') voices[name] = voice
  }
  return { provider: nonBlank(tts?.provider), voices, stt: nonBlank(object(object(config)?.stt)?.provider) }
}

const defaultVoices: Record<string, string> = {
  edge: 'en-US-AriaNeural',
  elevenlabs: 'pNInz6obpgDQGcFmaJgB',
  gemini: 'Kore',
  xai: 'eve',
  mistral: 'c69964a6-ab8b-4f8a-9465-ec0925096ec8',
  minimax: 'English_expressive_narrator',
  kittentts: 'Jasper',
  piper: 'en_US-lessac-medium',
  deepinfra: 'default'
}

export const defaultVoice = (provider: string) => defaultVoices[provider] ?? ''

export function spokenIn(config: VoiceConfig): Spoken {
  const provider = config.provider ?? 'edge'
  return { provider, voice: config.voices[provider] ?? defaultVoice(provider) }
}

const knownVoices: Record<string, string[]> = {
  edge: ['en-US-AriaNeural', 'en-US-JennyNeural', 'en-US-AndrewNeural', 'en-US-BrianNeural', 'en-GB-SoniaNeural'],
  openai: ['alloy', 'ash', 'ballad', 'cedar', 'coral', 'echo', 'fable', 'marin', 'nova', 'onyx', 'sage', 'shimmer', 'verse'],
  // The defaults file names Kore; Hermes's TTS notes add these.
  gemini: ['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede', 'Zephyr'],
  xai: ['eve']
}

/** Voices named in Hermes's own comments, plus any a Bot already has. */
export function voicesOf(provider: string, extras: readonly string[]): string[] {
  const list = [...new Set([...(knownVoices[provider] ?? []), ...extras.filter(Boolean)])]
  return list.length ? list : [defaultVoice(provider)].filter(Boolean)
}

/** The value most Bots have; a tie takes the main Bot's. */
export function sharedValue<T>(values: ReadonlyArray<{ profile: string; value: T }>, main: string, same: (left: T, right: T) => boolean): T | null {
  const counts: Array<{ value: T; count: number }> = []
  for (const { value } of values) {
    const found = counts.find((entry) => same(entry.value, value))
    if (found) found.count++
    else counts.push({ value, count: 1 })
  }
  if (!counts.length) return null
  const best = Math.max(...counts.map(({ count }) => count))
  const tied = counts.filter(({ count }) => count === best)
  if (tied.length === 1) return tied[0]!.value
  return (values.find(({ profile }) => profile === main) ?? { value: tied[0]!.value }).value
}

/** Names at most three Bots, then "and N more". */
export function namedBots(bots: ReadonlyArray<{ name: string }>): string {
  const names = bots.map(({ name }) => name)
  if (names.length <= 1) return names[0] ?? ''
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  const three = `${names[0]}, ${names[1]} and ${names[2]}`
  return names.length === 3 ? three : `${three} and ${names.length - 3} more`
}

export function displayVoice(voice: string): string {
  if (voice.endsWith('Neural')) return voice.split('-').at(-1)!.slice(0, -'Neural'.length) || voice
  if (voice === 'pNInz6obpgDQGcFmaJgB') return 'Adam'
  return voice || 'Default'
}

const providerNames: Record<string, string> = {
  local: 'Local',
  groq: 'Groq',
  openai: 'OpenAI',
  mistral: 'Mistral',
  xai: 'xAI',
  elevenlabs: 'ElevenLabs',
  deepinfra: 'DeepInfra',
  gemini: 'Gemini'
}
export const displayProvider = (provider: string) => providerNames[provider] ?? provider

/** Hermes's `web_server_config.py` `stt.provider`. */
export const dictationProviders = ['local', 'groq', 'openai', 'mistral', 'xai', 'elevenlabs', 'deepinfra', 'gemini']
