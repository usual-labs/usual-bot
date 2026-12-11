/**
 * Port of UsualUI/Call/CallSettings.swift: the call's engine, and Read Aloud's voice, speed and
 * language, kept per browser between calls.
 *
 * The web has no speech recognizer of its own (docs/agents/web.md › Not on the web), so there's
 * no On-device engine: Automatic is GPT-Live when the Bot's gateway is set to it and can run it,
 * and Gateway otherwise. On the Mac Automatic never picks Gateway, because Gateway sends your voice
 * off the device and may cost money; on the web that's the only way a call can hear you, and the
 * settings say so.
 */
import { local } from '@/lib/storage'
import { Observable } from '@/model/observable'
import type { VoiceLiveStatus } from '@/model/voice/voiceLive'

/** `''` is Automatic, `gateway` the Bot's own speech-to-text and text-to-speech on Hermes, `gpt-live` OpenAI's full-duplex voice. */
export type CallEngineChoice = '' | 'gateway' | 'gpt-live'

/** Which engine a call runs on; `unavailable` says why the chosen one can't run, rather than using another. */
export type CallEngine = { kind: 'gateway' } | { kind: 'gptLive' } | { kind: 'unavailable'; problem: string }

export const callSpeeds = [0.75, 1, 1.25, 1.5, 2] as const

const keys = { engine: 'callEngine', voice: 'callVoice', speed: 'callSpeed', language: 'callLanguage' } as const

/** The engine for `choice`, given what the gateway said about GPT-Live (`null`: no answer). */
export function resolveCallEngine(choice: CallEngineChoice, status: VoiceLiveStatus | null): CallEngine {
  if (choice === 'gateway') return { kind: 'gateway' }
  if (choice === 'gpt-live') {
    if (status?.available) return { kind: 'gptLive' }
    return {
      kind: 'unavailable',
      problem: `GPT-Live can’t start: ${status?.reason ?? 'the gateway didn’t answer'}. Choose Gateway in the call settings to talk anyway.`
    }
  }
  return status?.mode === 'gpt-live' && status.available ? { kind: 'gptLive' } : { kind: 'gateway' }
}

/** The per-browser choices, shared by Settings › Voice and the controls inside a call. */
export class VoicePreferences extends Observable {
  get engine(): CallEngineChoice {
    const value = local.get(keys.engine)
    return value === 'gateway' || value === 'gpt-live' ? value : ''
  }

  set engine(value: CallEngineChoice) {
    local.set(keys.engine, value || null)
    this.changed()
  }

  /** The language Read Aloud speaks, as a BCP 47 tag; `''` follows the browser's. */
  get language(): string {
    return local.get(keys.language) ?? ''
  }

  set language(value: string) {
    local.set(keys.language, value || null)
    // A voice is for one language.
    local.set(keys.voice, null)
    this.changed()
  }

  /** The chosen voice's `voiceURI`; `''` is the best one for the language. */
  get voice(): string {
    return local.get(keys.voice) ?? ''
  }

  set voice(value: string) {
    local.set(keys.voice, value || null)
    this.changed()
  }

  get speed(): number {
    const value = Number(local.get(keys.speed))
    return value > 0 ? value : 1
  }

  set speed(value: number) {
    local.set(keys.speed, value === 1 ? null : String(value))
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
