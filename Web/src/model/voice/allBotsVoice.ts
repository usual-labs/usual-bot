/**
 * Port of HermesKit/Voice/AllBotsVoice.swift and Stores/AppModel+Voice.swift.
 *
 * Every Bot's gateway voice and speech-to-text, read and written one profile at a time through
 * `/api/config`. Settings › Voice shows one choice for all of them. The app never calls
 * `/api/audio/voice-config`, which returns provider keys, and never writes `voice.voice_chat_mode` or
 * `voice.gpt_live.voice`.
 */
import { ApiFailure } from '@/api'
import type { GatewayHTTP } from '@/gateway/http'
import { describeError } from '@/gateway/errors'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { isMainBot, profileOf } from '@/model/contact'
import { Observable } from '@/model/observable'
import { parseVoiceConfig, sharedValue, spokenIn, voiceField, voicesOf, type DictationProvider, type Spoken, type VoiceConfig } from '@/model/voice/voiceConfig'
import { watch } from '@/model/watch/watch'

export interface VoiceBot {
  profile: string
  name: string
}

export interface VoiceWriteResult {
  summary: string
  failures: Array<{ bot: VoiceBot; line: string }>
}

interface Reading {
  spoken: Spoken
  dictation: DictationProvider
  voices: Record<string, string>
}

type Retry = { kind: 'voice'; voice: string } | { kind: 'dictation'; provider: string } | { kind: 'shared'; bot: VoiceBot }

const offline = 'Offline. Change voices when the gateway is back.'
const sameSpoken = (left: Spoken, right: Spoken) => left.provider === right.provider && left.voice === right.voice

export interface AllBotsVoiceOptions {
  http: () => GatewayHTTP | null
  isOnline: () => boolean
  isDemo?: boolean
}

export class AllBotsVoice extends Observable {
  spoken: Spoken | null = null
  /** `undefined` before any Bot was read. */
  dictation: DictationProvider | undefined = undefined
  voiceDiffers: VoiceBot[] = []
  dictationDiffers: VoiceBot[] = []
  /** Bots whose config couldn't be read. Unknown, not different. */
  unread: VoiceBot[] = []
  /** `current` of `total` while a write is under way. */
  writing: { current: number; total: number } | null = null
  lastWrite: VoiceWriteResult | null = null
  unavailableReason: string | null = null
  /** The demo's files: its writes stay in memory. */
  demoConfigs: Record<string, VoiceConfig> = {}
  demoRefuse = new Set<string>()

  private bots: VoiceBot[] = []
  private main = 'default'
  private known = new Map<string, Reading>()
  private refreshing = false
  /** A roster read that arrived while a write was under way. It runs when the write ends. */
  private refreshAfterWrite = false
  private retry: Retry | null = null

  constructor(private readonly options: AllBotsVoiceOptions) {
    super()
  }

  /** Automatic can't be written back once a provider is set, so it's offered only while every Bot is unset. */
  get offersAutomaticDictation(): boolean {
    return this.unread.length === 0 && this.known.size > 0 && [...this.known.values()].every(({ dictation }) => dictation === null)
  }

  get voiceChoices(): string[] {
    const readings = [...this.known.values()]
    return voicesOf(this.spoken?.provider ?? 'edge', readings.flatMap(({ voices, spoken }) => [...(this.spoken ? [voices[this.spoken.provider] ?? ''] : []), ...(spoken.provider === this.spoken?.provider ? [spoken.voice] : [])]))
  }

  get isLoaded(): boolean {
    return this.spoken !== null || this.unread.length > 0
  }

  setBots(bots: VoiceBot[], main: string) {
    this.bots = bots
    this.main = main
    // A write is still filling `known`: recomputing now would name Bots that already took the new
    // voice as different, and the shared row would jump.
    if (!this.writing) this.recompute()
  }

  /** Reads every Bot's file. A Bot that appears here is read, never written: the app writes only on a choice. */
  async refresh() {
    if (this.writing) {
      this.refreshAfterWrite = true
      return
    }
    this.unavailableReason = null
    if (this.options.isDemo) {
      this.known = new Map(this.bots.map(({ profile }) => [profile, readingOf(this.demoConfigs[profile] ?? { provider: null, voices: {}, stt: null })]))
      this.unread = []
      return this.recompute()
    }
    const http = this.options.http()
    if (!this.options.isOnline() || !http) {
      this.unavailableReason = offline
      return this.changed()
    }
    if (this.refreshing) return
    this.refreshing = true
    const known = new Map<string, Reading>()
    const unread: VoiceBot[] = []
    try {
      for (const bot of this.bots) {
        try {
          known.set(bot.profile, readingOf(parseVoiceConfig(await http(`/api/config?profile=${encodeURIComponent(bot.profile)}&include_defaults=false`))))
        } catch {
          unread.push(bot)
        }
      }
    } finally {
      this.refreshing = false
    }
    this.known = known
    this.unread = unread
    this.recompute()
  }

  setVoice(voice: string) {
    return this.writeVoice(voice, null)
  }

  async useVoiceForAll() {
    if (this.spoken) await this.setVoice(this.spoken.voice)
  }

  setDictation(provider: string) {
    return this.writeDictation(provider, null)
  }

  async useDictationForAll() {
    if (typeof this.dictation === 'string') await this.setDictation(this.dictation)
  }

  async tryAgain() {
    const { retry } = this
    const failed = new Set(this.lastWrite?.failures.map(({ bot }) => bot.profile) ?? [])
    if (retry?.kind === 'voice') await this.writeVoice(retry.voice, failed)
    else if (retry?.kind === 'dictation') await this.writeDictation(retry.provider, failed)
    else if (retry) await this.applyShared(retry.bot)
  }

  /**
   * A Bot made in the app gets the shared voice, and `stt.provider` when it isn't Automatic. A failure
   * doesn't undo the Bot: it shows in the differs line.
   */
  async applyShared(bot: VoiceBot) {
    if (!this.bots.some(({ profile }) => profile === bot.profile)) this.bots = [...this.bots, bot]
    const { spoken, dictation } = this
    if (!spoken) return
    const problem = await this.put(bot, { tts: ttsWrite(spoken), ...(dictation ? { stt: { provider: dictation } } : {}) })
    if (problem === null) {
      this.keep(bot, { spoken, dictation: dictation ?? null, voices: { [spoken.provider]: spoken.voice } })
      this.lastWrite = null
      this.retry = null
    } else {
      this.retry = { kind: 'shared', bot }
    }
    this.recompute()
  }

  private async writeVoice(voice: string, only: Set<string> | null) {
    if (!this.spoken) return
    const target: Spoken = { provider: this.spoken.provider, voice }
    await this.write(
      this.targets(only, (reading) => !sameSpoken(reading.spoken, target)),
      { kind: 'voice', voice },
      { tts: ttsWrite(target) },
      (reading) => ({ spoken: target, dictation: reading?.dictation ?? null, voices: { ...reading?.voices, [target.provider]: voice } })
    )
  }

  private async writeDictation(provider: string, only: Set<string> | null) {
    await this.write(
      this.targets(only, (reading) => reading.dictation !== provider),
      { kind: 'dictation', provider },
      { stt: { provider } },
      (reading) => ({ spoken: reading?.spoken ?? { provider: 'edge', voice: 'en-US-AriaNeural' }, dictation: provider, voices: reading?.voices ?? {} })
    )
  }

  /** The Bots a write goes to: those that differ, or, trying again, those that failed. One we couldn't read is left alone. */
  private targets(only: Set<string> | null, differs: (reading: Reading) => boolean): VoiceBot[] {
    return this.bots.filter(({ profile }) => {
      if (only && !only.has(profile)) return false
      const reading = this.known.get(profile)
      return reading ? differs(reading) : only !== null
    })
  }

  private async write(targets: VoiceBot[], retry: Retry, config: Record<string, unknown>, apply: (reading: Reading | undefined) => Reading) {
    if (this.writing) return
    this.lastWrite = null
    this.retry = null
    if (!targets.length) return this.changed()
    if (!this.options.isDemo && (!this.options.isOnline() || !this.options.http())) {
      this.unavailableReason = offline
      return this.changed()
    }
    const failures: VoiceWriteResult['failures'] = []
    for (const [index, bot] of targets.entries()) {
      this.writing = { current: index + 1, total: targets.length }
      this.changed()
      const problem = await this.put(bot, config)
      if (problem === null) this.keep(bot, apply(this.known.get(bot.profile)))
      else failures.push({ bot, line: problem })
    }
    watch('voice.set_for_all', { what: retry.kind, bots: targets.length, failed: failures.length || null })
    this.writing = null
    if (failures.length) {
      this.lastWrite = { summary: `Set for ${targets.length - failures.length} of ${targets.length} Bots.`, failures }
      this.retry = retry
    }
    this.recompute()
    if (!this.refreshAfterWrite) return
    this.refreshAfterWrite = false
    await this.refresh()
  }

  private keep({ profile }: VoiceBot, reading: Reading) {
    this.known.set(profile, reading)
    if (this.options.isDemo) this.demoConfigs[profile] = { provider: reading.spoken.provider, voices: { ...reading.voices, [reading.spoken.provider]: reading.spoken.voice }, stt: reading.dictation }
  }

  /** Writes one Bot's config; `null`, or why it didn't change. */
  private async put(bot: VoiceBot, config: Record<string, unknown>): Promise<string | null> {
    const managed = `${bot.name} didn’t change: its settings are managed on the gateway.`
    if (this.options.isDemo) return this.demoRefuse.has(bot.profile) ? managed : null
    const http = this.options.http()
    if (!http) return `${bot.name} didn’t change.`
    try {
      await http(`/api/config?profile=${encodeURIComponent(bot.profile)}`, { method: 'PUT', body: { config, profile: bot.profile } })
      return null
    } catch (error) {
      if (error instanceof ApiFailure && error.status === 409) return managed
      return `${bot.name} didn’t change: ${describeError(error)}`
    }
  }

  private recompute() {
    const readings = this.bots.flatMap((bot) => {
      const reading = this.known.get(bot.profile)
      return reading ? [{ bot, reading }] : []
    })
    this.spoken = sharedValue(readings.map(({ bot, reading }) => ({ profile: bot.profile, value: reading.spoken })), this.main, sameSpoken)
    this.dictation = readings.length ? sharedValue(readings.map(({ bot, reading }) => ({ profile: bot.profile, value: reading.dictation })), this.main, Object.is) : undefined
    this.voiceDiffers = readings.filter(({ reading }) => this.spoken && !sameSpoken(reading.spoken, this.spoken)).map(({ bot }) => bot)
    this.dictationDiffers = readings.filter(({ reading }) => reading.dictation !== this.dictation).map(({ bot }) => bot)
    this.changed()
  }
}

const readingOf = (config: VoiceConfig): Reading => ({ spoken: spokenIn(config), dictation: config.stt, voices: config.voices })
const ttsWrite = ({ provider, voice }: Spoken) => ({ provider, [provider]: { [voiceField(provider)]: voice } })

/** The Bots Settings › Voice reads and writes: every agent, hidden ones included. */
export function voiceBots(gateway: Pick<GatewayModel, 'contacts' | 'hiddenBots'>): { bots: VoiceBot[]; main: string } {
  const agents = [...gateway.contacts, ...gateway.hiddenBots].filter((contact) => contact.kind === 'agent')
  const bots = new Map(agents.map((contact) => [profileOf(contact), { profile: profileOf(contact), name: contact.name }]))
  const main = agents.find(isMainBot)
  return { bots: [...bots.values()], main: main ? profileOf(main) : 'default' }
}

const made = new WeakMap<GatewayModel, AllBotsVoice>()

/** One gateway's voices, kept with it. Reads again when its Bots change, once Settings has loaded them. */
export function allBotsVoice(gateway: GatewayModel): AllBotsVoice {
  const existing = made.get(gateway)
  if (existing) return existing
  const voice = new AllBotsVoice({ http: () => gateway.http, isOnline: () => gateway.isDemo || gateway.onlineLink !== null, isDemo: gateway.isDemo })
  made.set(gateway, voice)
  let names = ''
  const sync = () => {
    const { bots, main } = voiceBots(gateway)
    const next = JSON.stringify([bots, main])
    if (next === names) return
    names = next
    voice.setBots(bots, main)
    if (voice.isLoaded) void voice.refresh()
  }
  sync()
  gateway.subscribe(sync)
  return voice
}
