/** `speechSynthesis`, as far as Read Aloud and Settings › Voice use a browser's, with iOS's own voices. Loaded by index.ts. */
import { requireOptionalNativeModule } from 'expo'
import { appleSpeed, voicePreferences } from '@/model/voice/callSettings'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { deviceLanguage } from './device'

type Speech = typeof import('expo-speech')
type Voice = Awaited<ReturnType<Speech['getAvailableVoicesAsync']>>[number]
type Kept = Pick<SpeechSynthesisVoice, 'voiceURI' | 'name' | 'lang' | 'localService' | 'default'>

/** iOS's joke and robot voices: bells, bubbles and the like. */
const isNovelty = ({ identifier }: Voice) => identifier.startsWith('com.apple.speech.synthesis.voice.') || identifier.startsWith('com.apple.eloquence.')

/** Each language's `default` is its best voice: one you downloaded, then one with the phone's own accent. */
export function keptVoices(voices: Voice[], own = deviceLanguage()): Kept[] {
  const score = (voice: Voice) => (voice.quality === 'Enhanced' ? 2 : 0) + (voice.language === own ? 1 : 0)
  const best = new Map<string, Voice>()
  const kept = voices.filter((voice) => !isNovelty(voice))
  for (const voice of kept) {
    const code = voice.language.split('-')[0]!
    const other = best.get(code)
    if (!other || score(voice) > score(other)) best.set(code, voice)
  }
  return kept.map((voice) => ({ voiceURI: voice.identifier, name: voice.quality === 'Enhanced' && !/enhanced|premium/i.test(voice.name) ? `${voice.name} (Enhanced)` : voice.name, lang: voice.language, localService: true, default: best.get(voice.language.split('-')[0]!) === voice }))
}

class PhoneUtterance {
  lang = ''
  voice: Kept | null = null
  rate = 1
  onend: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor(readonly text: string) {}
}

class PhoneSpeech {
  private voices: Kept[] = []
  private asked = false
  private readonly listeners = new Set<() => void>()

  constructor(private readonly speech: Speech) {}

  /** Empty until iOS has listed them, which `voiceschanged` tells: asking takes it a moment. */
  getVoices(): Kept[] {
    if (!this.asked) {
      this.asked = true
      const ms = stopwatch()
      this.speech.getAvailableVoicesAsync().then(
        (voices) => {
          this.voices = keptVoices(voices)
          watch('speech.voices', { count: voices.length, ms: ms() })
          for (const listener of this.listeners) listener()
        },
        (error: unknown) => {
          this.asked = false
          watch('problem.voices', { words: safeWords(error) })
        }
      )
    }
    return this.voices
  }

  addEventListener(_: 'voiceschanged', listener: () => void) {
    this.listeners.add(listener)
  }

  removeEventListener(_: 'voiceschanged', listener: () => void) {
    this.listeners.delete(listener)
  }

  speak(utterance: PhoneUtterance) {
    this.speech.speak(utterance.text, {
      language: utterance.lang,
      rate: appleSpeed(utterance.rate),
      // Before the list has come, the one you chose is still known by its name.
      voice: utterance.voice?.voiceURI ?? (voicePreferences.voice || undefined),
      onDone: () => utterance.onend?.(),
      onError: () => utterance.onerror?.()
    })
  }

  cancel() {
    void this.speech.stop()
  }
}

export function speakWith(speech: Speech) {
  Object.assign(globalThis, { speechSynthesis: new PhoneSpeech(speech), SpeechSynthesisUtterance: PhoneUtterance })
}

// A build from before it was added has no voice, and the app starts all the same.
if (requireOptionalNativeModule('ExpoSpeech')) speakWith(require('expo-speech') as Speech)
