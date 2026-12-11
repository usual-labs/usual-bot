/**
 * Port of UsualUI/Thread/ReadAloud.swift.
 *
 * Reads a message aloud with the browser's voice from Settings › Voice (`speechSynthesis`). One
 * message at a time, never together with the chat's player (`claimSound`), and not during a call,
 * whose microphone would hear the reading.
 */
import { Observable } from '@/model/observable'
import { chosenVoice, voicePreferences, type VoicePreferences } from '@/model/voice/callSettings'
import { claimSound, onSoundClaimed } from '@/model/voice/sounds'
import { SpokenReply } from '@/model/voice/spokenReply'

/** Says sentences aloud: the browser's voice in the page; a silent one in tests. */
export interface ReadingVoice {
  /** Says `sentences` in turn, then calls `finished`, unless `stop` came first. */
  speak(sentences: string[], finished: () => void): void
  stop(): void
}

export class ReadAloud extends Observable {
  /** The message being read, or `null`. */
  key: string | null = null
  /** Calls running now. */
  private calls = 0
  /** Which reading is current, so one that ended late doesn't end the next. */
  private token = 0

  constructor(private readonly voice: ReadingVoice) {
    super()
    onSoundClaimed((owner) => {
      if (owner !== 'readAloud') this.stop()
    })
  }

  get inCall() {
    return this.calls > 0
  }

  /** Reads `markdown` as words, in place of whatever was read or played before. */
  read(markdown: string, key: string) {
    this.stop()
    const sentences = new SpokenReply().sentences(markdown, true)
    if (this.inCall || !sentences.length) return
    claimSound('readAloud')
    const token = ++this.token
    this.key = key
    this.changed()
    this.voice.speak(sentences, () => {
      if (this.token !== token) return
      this.key = null
      this.changed()
    })
  }

  stop() {
    if (this.key === null) return
    this.token++
    this.key = null
    this.voice.stop()
    this.changed()
  }

  /** Stops what's read in `scope` (a key's first part, before a NUL), as when you leave the chat. */
  stopIn(scope: string) {
    if (this.key?.startsWith(`${scope}\u0000`)) this.stop()
  }

  callStarted() {
    this.calls++
    this.stop()
  }

  callEnded() {
    this.calls = Math.max(this.calls - 1, 0)
  }

  /** A key for a message shown in `scope`. */
  static key(scope: string, chat: string, item: number | string): string {
    return [scope, chat, String(item)].join('\u0000')
  }
}

/** The browser's voice, with the language, voice and speed chosen in Settings › Voice. */
export class BrowserVoice implements ReadingVoice {
  /** Kept, as some browsers drop an utterance's events once nothing holds it. */
  private utterances: SpeechSynthesisUtterance[] = []

  constructor(private readonly preferences: VoicePreferences = voicePreferences) {}

  static get isAvailable() {
    return typeof window !== 'undefined' && 'speechSynthesis' in window
  }

  speak(sentences: string[], finished: () => void) {
    this.stop()
    if (!BrowserVoice.isAvailable) return finished()
    const synthesis = window.speechSynthesis
    const voice = chosenVoice(this.preferences, synthesis.getVoices())
    const utterances = sentences.map((sentence) => {
      const utterance = new SpeechSynthesisUtterance(sentence)
      utterance.lang = voice?.lang ?? this.preferences.effectiveLanguage
      if (voice) utterance.voice = voice
      utterance.rate = this.preferences.speed
      return utterance
    })
    this.utterances = utterances
    const last = utterances[utterances.length - 1]
    if (!last) return finished()
    const done = () => {
      if (this.utterances !== utterances) return
      this.utterances = []
      finished()
    }
    last.onend = done
    // A voice that can't speak ends the reading rather than leave it stuck.
    for (const utterance of utterances) utterance.onerror = done
    for (const utterance of utterances) synthesis.speak(utterance)
  }

  stop() {
    this.utterances = []
    if (BrowserVoice.isAvailable) window.speechSynthesis.cancel()
  }
}

export const readAloudModel = new ReadAloud(new BrowserVoice())
