/**
 * The call's engine, who hears dictation, and Read Aloud's voice, speed and language, kept on this
 * device between calls.
 *
 * A page alone, as in development, has no speech recognizer, so there it has no On-device engine: Automatic is GPT-Live when the Bot's gateway is set to it and can run it,
 * and Gateway otherwise. On the phone and in the Mac app Automatic never picks Gateway,
 * because Gateway sends your voice off the device and may cost money; in a browser that's the only
 * way a call can hear you, and the settings say so.
 */
import { local } from '@/lib/storage'
import { Observable } from '@/model/observable'
import type { VoiceLiveStatus } from '@/model/voice/voiceLive'

/** `''` is Automatic, `apple` this device's own speech, `gateway` the Bot's own speech-to-text and text-to-speech on Hermes, `gpt-live` OpenAI's full-duplex voice. */
export type CallEngineChoice = '' | 'apple' | 'gateway' | 'gpt-live'

/** A browser's. */
export const callEngines: Array<{ value: CallEngineChoice; label: string }> = [
  { value: '', label: 'Automatic' },
  { value: 'gateway', label: 'Gateway' },
  { value: 'gpt-live', label: 'GPT-Live' }
]

/** Where this device can hear and speak by itself, in the Mac app's order. */
export const ownCallEngines: Array<{ value: CallEngineChoice; label: string }> = [
  { value: '', label: 'Automatic' },
  { value: 'apple', label: 'On-device' },
  { value: 'gateway', label: 'Gateway' },
  { value: 'gpt-live', label: 'GPT-Live' }
]

/** Who turns your speech into text in the message box: `''` this device, where it can, or the Bot's own speech-to-text on Hermes. */
export type DictationEngineChoice = '' | 'gateway'

/** Which engine a call runs on; `unavailable` says why the chosen one can't run, rather than using another. */
export type CallEngine = { kind: 'onDevice' } | { kind: 'gateway' } | { kind: 'gptLive' } | { kind: 'unavailable'; problem: string }

export const callSpeeds = [0.75, 1, 1.25, 1.5, 1.75, 2] as const

/** The step nearest `value`, clamped to the slider's ends. */
export function snappedSpeed(value: number): number {
  return callSpeeds.reduce<number>((nearest, step) => (Math.abs(step - value) < Math.abs(nearest - value) ? step : nearest), callSpeeds[0])
}

/**
 * What to ask Apple's voices for so they speak at `speed`. They don't go by it themselves: asked for
 * 2 they speak 4 times as fast, for 0.75 hardly slower (measured on macOS 27.3, four voices).
 */
export const appleSpeed = (speed: number) => (speed > 1 ? 1 + (speed - 1) / 3 : 2 * speed - 1)

/** `1.25×`, as the call and Settings write a speed. */
export const speedLabel = (value: number) => `${snappedSpeed(value)}×`

/** `1.25 times`, for a screen reader. */
export const spokenSpeed = (value: number) => `${snappedSpeed(value)} times`

const keys = { engine: 'callEngine', voice: 'callVoice', speed: 'callSpeed', language: 'callLanguage', dictation: 'dictationEngine', microphone: 'microphone' } as const

/** The engine for `choice`, given what the gateway said about GPT-Live (`null`: no answer). `hasOwn`: this device can hear and speak by itself. */
export function resolveCallEngine(choice: CallEngineChoice, status: VoiceLiveStatus | null, hasOwn = false): CallEngine {
  const own: CallEngine = { kind: hasOwn ? 'onDevice' : 'gateway' }
  if (choice === 'apple') return own
  if (choice === 'gateway') return { kind: 'gateway' }
  if (choice === 'gpt-live') {
    if (status?.available) return { kind: 'gptLive' }
    return {
      kind: 'unavailable',
      problem: `GPT-Live can’t start: ${status?.reason ?? 'the gateway didn’t answer'}. Choose ${hasOwn ? 'On-device' : 'Gateway'} in call settings.`
    }
  }
  return status?.mode === 'gpt-live' && status.available ? { kind: 'gptLive' } : own
}

/** The per-browser choices, shared by Settings › Voice and the controls inside a call. */
export class VoicePreferences extends Observable {
  constructor() {
    super()
    for (const key of [keys.speed, keys.language]) local.onChange(key, () => this.changed())
  }

  get engine(): CallEngineChoice {
    const value = local.get(keys.engine)
    return value === 'apple' || value === 'gateway' || value === 'gpt-live' ? value : ''
  }

  set engine(value: CallEngineChoice) {
    local.set(keys.engine, value || null)
    this.changed()
  }

  get dictation(): DictationEngineChoice {
    return local.get(keys.dictation) === 'gateway' ? 'gateway' : ''
  }

  set dictation(value: DictationEngineChoice) {
    local.set(keys.dictation, value || null)
    this.changed()
  }

  /** The language Read Aloud speaks and an on-device call hears, as a BCP 47 tag; `''` follows the browser's, or the device's. */
  get language(): string {
    return local.get(keys.language) ?? ''
  }

  set language(value: string) {
    local.set(keys.language, value || null)
    // A voice is for one language.
    local.set(keys.voice, null)
    this.changed()
  }

  /** The chosen voice's `voiceURI`, or Apple's identifier for one of the Mac's; `''` is the best one for the language. */
  get voice(): string {
    return local.get(keys.voice) ?? ''
  }

  set voice(value: string) {
    local.set(keys.voice, value || null)
    this.changed()
  }

  /** Snapped to a step; missing reads as 1. */
  get speed(): number {
    const saved = local.get(keys.speed)
    return saved === null || Number.isNaN(Number(saved)) ? 1 : snappedSpeed(Number(saved))
  }

  set speed(value: number) {
    const speed = snappedSpeed(value)
    local.set(keys.speed, speed === 1 ? null : String(speed))
    this.changed()
  }

  /**
   * The microphone's `deviceId`; `''` is the system's. Only what the page records hears it: the Mac's own
   * dictation and On-device calls use the system's.
   */
  get microphone(): string {
    return local.get(keys.microphone) ?? ''
  }

  set microphone(value: string) {
    local.set(keys.microphone, value || null)
    this.changed()
  }

  /** The language you're answered in: the one chosen, or the browser's. */
  get effectiveLanguage(): string {
    return this.language || (typeof navigator !== 'undefined' ? navigator.language : 'en-US')
  }
}

export const voicePreferences = new VoicePreferences()

/** The browser's voices for `language`, ones on this device first (the others send the words to a speech service). */
export function voicesFor(language: string, voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const code = language.split('-')[0]!.toLowerCase()
  return voices
    .filter((voice) => voice.lang.replace('_', '-').split('-')[0]!.toLowerCase() === code)
    .sort((left, right) => Number(right.localService) - Number(left.localService) || Number(right.default) - Number(left.default) || left.name.localeCompare(right.name))
}

/** The chosen voice if the browser has it for the language, else the best one. */
export function chosenVoice(preferences: VoicePreferences, voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const matching = voicesFor(preferences.effectiveLanguage, voices)
  return matching.find((voice) => voice.voiceURI === preferences.voice) ?? matching[0] ?? null
}

/** Languages the browser has voices for, by their names in the browser's language. */
export function voiceLanguages(voices: readonly SpeechSynthesisVoice[]): Array<{ tag: string; name: string }> {
  const names = typeof Intl !== 'undefined' && 'DisplayNames' in Intl ? new Intl.DisplayNames(undefined, { type: 'language' }) : null
  const tags = [...new Set(voices.map((voice) => voice.lang.replace('_', '-')))].filter(Boolean)
  return tags.map((tag) => ({ tag, name: safeName(names, tag) })).sort((left, right) => left.name.localeCompare(right.name))
}

function safeName(names: Intl.DisplayNames | null, tag: string): string {
  try {
    return names?.of(tag) ?? tag
  } catch {
    return tag
  }
}

/** What `getUserMedia` asks for besides its own: the chosen microphone, or the system's when it's gone. */
export function chosenMicrophone(): { deviceId?: { ideal: string } } {
  const id = voicePreferences.microphone
  return id ? { deviceId: { ideal: id } } : {}
}
