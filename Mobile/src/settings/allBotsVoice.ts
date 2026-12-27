/**
 * Port of HermesKit/Voice/AllBotsVoice.swift: one gateway voice and one speech-to-text for every Bot.
 * Hermes keeps both in each Bot's own config, read and written a Bot at a time through `/api/config`.
 * Never `/api/audio/voice-config`: it returns the providers' keys.
 */
import { describeError } from '@/gateway/errors'
import { GatewayHTTPFailure } from '@/gateway/http'
import { field, isObject, nonBlank, str } from '@/gateway/json'
import { isMainBot, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { stopwatch, watch } from '@/model/watch/watch'

export interface VoiceBot {
  profile: string
  name: string
}

interface Reading {
  provider: string
  voice: string
  /** What hears you; `null` is Hermes's own pick: Nous if signed in, else Whisper there. */
  ears: string | null
  /** Every voice its config names, for the list of choices. */
  voices: string[]
}

/** Hermes's `config_defaults.py`: what a Bot speaks with when its config says nothing. */
const defaults: Record<string, string> = {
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
/** The voices Hermes's own comments name. */
const named: Record<string, string[]> = {
  edge: ['en-US-AriaNeural', 'en-US-JennyNeural', 'en-US-AndrewNeural', 'en-US-BrianNeural', 'en-GB-SoniaNeural'],
  openai: ['alloy', 'ash', 'ballad', 'cedar', 'coral', 'echo', 'fable', 'marin', 'nova', 'onyx', 'sage', 'shimmer', 'verse'],
  gemini: ['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede', 'Zephyr'],
  xai: ['eve']
}
const voiceField = (provider: string) => (['elevenlabs', 'xai', 'mistral', 'minimax'].includes(provider) ? 'voice_id' : 'voice')

export const earProviders: Record<string, string> = { local: 'Local', groq: 'Groq', openai: 'OpenAI', mistral: 'Mistral', xai: 'xAI', elevenlabs: 'ElevenLabs', deepinfra: 'DeepInfra', gemini: 'Gemini' }

export function voiceName(voice: string): string {
  if (voice === defaults.elevenlabs) return 'Adam'
  return /([^-]+)Neural$/.exec(voice)?.[1] ?? (voice || 'Default')
}

/** At most three Bots by name. */
export function namedBots(bots: VoiceBot[]): string {
  const names = bots.map((bot) => bot.name)
  if (names.length < 2) return names[0] ?? ''
  if (names.length <= 3) return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
}

export function readingOf(config: unknown): Reading {
  const tts = field(config, 'tts')
  const provider = nonBlank(str(field(tts, 'provider'))) ?? 'edge'
  const voices = isObject(tts) ? Object.entries(tts).flatMap(([name, value]) => nonBlank(str(field(value, voiceField(name)))) ?? []) : []
  return { provider, voice: nonBlank(str(field(field(tts, provider), voiceField(provider)))) ?? defaults[provider] ?? '', ears: nonBlank(str(field(field(config, 'stt'), 'provider'))) ?? null, voices }
}

/** What most have; a tie goes to the main Bot's. */
function shared(values: Array<{ value: string; isMain: boolean }>): string | null {
  const counts = new Map<string, number>()
  for (const { value } of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  const most = Math.max(0, ...counts.values())
  const tied = [...counts].filter(([, count]) => count === most).map(([value]) => value)
  if (tied.length < 2) return tied[0] ?? null
  return values.find(({ isMain }) => isMain)?.value ?? tied[0]!
}

type Change = { voice: string } | { ears: string }

export class AllBotsVoice extends Observable {
  spoken: { provider: string; voice: string } | null = null
  /** `undefined` until it's read. */
  ears: string | null | undefined = undefined
  voiceDiffers: VoiceBot[] = []
  earsDiffer: VoiceBot[] = []
  /** Bots whose config couldn't be read: not known, rather than different. */
  unread: VoiceBot[] = []
  writing: { current: number; total: number } | null = null
  failed: { change: Change; done: number; of: number; bots: Array<VoiceBot & { line: string }> } | null = null
  private known = new Map<string, Reading>()
  private isReading = false

  constructor(private readonly gateway: GatewayModel) {
    super()
  }

  private get contacts() {
    return [...this.gateway.contacts, ...this.gateway.hiddenBots].filter((contact) => contact.kind === 'agent')
  }

  private get bots(): VoiceBot[] {
    return this.contacts.map((contact) => ({ profile: profileOf(contact), name: contact.name }))
  }

  get voiceChoices(): string[] {
    const provider = this.spoken?.provider ?? 'edge'
    const own = [...this.known.values()].filter((reading) => reading.provider === provider).flatMap((reading) => [...reading.voices, reading.voice])
    const list = [...new Set([...(named[provider] ?? []), ...own.filter(Boolean)])]
    return list.length > 0 ? list : [defaults[provider] ?? '']
  }

  async refresh() {
    if (this.isReading || this.writing) return
    this.isReading = true
    const ms = stopwatch()
    const known = new Map<string, Reading>()
    const unread: VoiceBot[] = []
    await Promise.all(
      this.bots.map(async (bot) => {
        try {
          known.set(bot.profile, readingOf(await this.read(bot)))
        } catch {
          unread.push(bot)
        }
      })
    )
    this.isReading = false
    this.known = known
    this.unread = unread
    watch('voice.read', { bots: known.size, unread: unread.length, ms: ms() })
    this.settle()
  }

  setVoice = (voice: string) => this.write({ voice })
  setEars = (provider: string) => this.write({ ears: provider })

  async tryAgain() {
    if (this.failed) await this.write(this.failed.change, new Set(this.failed.bots.map((bot) => bot.profile)))
  }

  private async write(change: Change, only?: Set<string>) {
    if (this.writing || !this.spoken) return
    const { provider } = this.spoken
    const targets = this.bots.filter((bot) => {
      const reading = this.known.get(bot.profile)
      if (only) return only.has(bot.profile)
      return reading !== undefined && ('voice' in change ? reading.provider !== provider || reading.voice !== change.voice : reading.ears !== change.ears)
    })
    const config = 'voice' in change ? { tts: { provider, [provider]: { [voiceField(provider)]: change.voice } } } : { stt: { provider: change.ears } }
    const bots: Array<VoiceBot & { line: string }> = []
    this.failed = null
    for (const [index, bot] of targets.entries()) {
      this.writing = { current: index + 1, total: targets.length }
      this.changed()
      try {
        await this.save(bot, config)
        const reading = this.known.get(bot.profile) ?? readingOf(config)
        this.known.set(bot.profile, 'voice' in change ? { ...reading, provider, voice: change.voice } : { ...reading, ears: change.ears })
      } catch (error) {
        const isManaged = error instanceof GatewayHTTPFailure && error.status === 409
        bots.push({ ...bot, line: `${bot.name} didn’t change: ${isManaged ? 'its settings are managed on the gateway.' : describeError(error)}` })
      }
    }
    this.writing = null
    if (bots.length > 0) this.failed = { change, done: targets.length - bots.length, of: targets.length, bots }
    watch('voice.written', { what: 'voice' in change ? 'voice' : 'dictation', bots: targets.length, failed: bots.length })
    this.settle()
  }

  private settle() {
    const readings = this.contacts.flatMap((contact) => {
      const reading = this.known.get(profileOf(contact))
      return reading ? [{ bot: { profile: profileOf(contact), name: contact.name }, reading, isMain: isMainBot(contact) }] : []
    })
    const voiceKey = (reading: Reading) => JSON.stringify([reading.provider, reading.voice])
    const earsKey = (reading: Reading) => JSON.stringify(reading.ears)
    const voice = shared(readings.map(({ reading, isMain }) => ({ value: voiceKey(reading), isMain })))
    const ears = shared(readings.map(({ reading, isMain }) => ({ value: earsKey(reading), isMain })))
    if (voice === null || ears === null) this.spoken = null
    else {
      const [provider, name] = JSON.parse(voice) as [string, string]
      this.spoken = { provider, voice: name }
    }
    this.ears = ears === null ? undefined : (JSON.parse(ears) as string | null)
    this.voiceDiffers = readings.filter(({ reading }) => voiceKey(reading) !== voice).map(({ bot }) => bot)
    this.earsDiffer = readings.filter(({ reading }) => earsKey(reading) !== ears).map(({ bot }) => bot)
    this.changed()
  }

  private demo = new Map<string, unknown>()

  private async read(bot: VoiceBot): Promise<unknown> {
    if (this.gateway.isDemo) return this.demo.get(bot.profile) ?? (['atlas', 'ops'].includes(bot.profile) ? { tts: { provider: 'edge', edge: { voice: 'en-GB-SoniaNeural' } } } : {})
    if (!this.gateway.http) throw new Error('The gateway is out of reach.')
    return this.gateway.http(`/api/config?profile=${encodeURIComponent(bot.profile)}&include_defaults=false`)
  }

  private async save(bot: VoiceBot, config: Record<string, unknown>) {
    if (this.gateway.isDemo) return void this.demo.set(bot.profile, { ...((await this.read(bot)) as object), ...config })
    if (!this.gateway.http) throw new Error('The gateway is out of reach.')
    await this.gateway.http(`/api/config?profile=${encodeURIComponent(bot.profile)}`, { method: 'PUT', body: { config, profile: bot.profile } })
  }
}

const kept = new WeakMap<GatewayModel, AllBotsVoice>()

export function allBotsVoice(gateway: GatewayModel): AllBotsVoice {
  let voice = kept.get(gateway)
  if (!voice) kept.set(gateway, (voice = new AllBotsVoice(gateway)))
  return voice
}
