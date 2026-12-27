/** The Mac's own ears and voice, over Usual Bot Desktop's bridge (`shared/desktopSpeech.ts`). */
import type { DesktopSpeech, DesktopSpeechLists } from '@shared/desktopSpeech'
import { desktop } from '@/lib/desktop'
import { Observable } from '@/model/observable'
import { appleSpeed, voicePreferences } from '@/model/voice/callSettings'
import type { Heard, OwnHearing, OwnSpeech, SpeechOff } from '@/model/voice/ownSpeech'

export class MacSpeech extends Observable implements OwnSpeech {
  /** The Mac's languages and voices; `null` until they're read. */
  lists: DesktopSpeechLists | null = null
  isUndecided = false
  /** Numbers for what's heard and said, so what's left of an earlier one counts for nothing. */
  private count = 0
  private readonly hearings = new Map<number, (heard: Heard) => void>()
  private saying: { token: number; sound: (pcm: Uint8Array, rate: number) => void; done: () => void } | null = null

  constructor(private readonly bridge: DesktopSpeech) {
    super()
    bridge.onWords(({ token, words, endsUtterance, ended, error }) => {
      const heard = this.hearings.get(token)
      if (ended) this.hearings.delete(token)
      heard?.({ words: words ?? '', endsUtterance: endsUtterance === true, ended: ended === true, error: error ?? null })
    })
    bridge.onSaid(({ token, pcm, rate, ended }) => {
      const saying = this.saying
      if (saying?.token !== token) return
      if (pcm && rate) saying.sound(pcm, rate)
      if (!ended) return
      this.saying = null
      saying.done()
    })
    void bridge.permission().then(
      (answer) => (this.isUndecided = answer === 'undecided'),
      () => undefined
    )
  }

  /** Reads what's installed: again each time it's shown, as you can add voices in System Settings meanwhile. */
  async load() {
    const lists = await this.bridge.lists().catch(() => null)
    if (!lists) return
    this.lists = lists
    this.changed()
  }

  async allow(): Promise<SpeechOff | null> {
    const answer = await this.bridge.ask()
    this.isUndecided = false
    return answer === 'allowed' ? null : answer === 'microphoneOff' ? 'microphone' : 'speech'
  }

  hear(options: { language: string | null; onDevice: boolean }, heard: (heard: Heard) => void): OwnHearing {
    const { bridge } = this
    const token = ++this.count
    this.hearings.set(token, heard)
    const isOn = () => this.hearings.has(token)
    return {
      started: bridge.hear(token, options).catch(() => 'unavailable' as const),
      sound: (pcm) => isOn() && bridge.sound(token, pcm),
      finish: () => isOn() && bridge.finish(token),
      stop: () => {
        if (this.hearings.delete(token)) bridge.stop(token)
      }
    }
  }

  say(sentence: { text: string; language: string | null; voice: string | null; speed: number }, sound: (pcm: Uint8Array, rate: number) => void): Promise<void> {
    this.hush()
    const token = ++this.count
    return new Promise((done) => {
      this.saying = { token, sound, done }
      this.bridge.say(token, { ...sentence, speed: appleSpeed(sentence.speed) })
    })
  }

  hush() {
    const saying = this.saying
    if (!saying) return
    this.saying = null
    this.bridge.hush()
    saying.done()
  }

  languageName(tag: string | null): string {
    const wanted = tag ?? this.lists?.language ?? navigator.language
    const known = this.lists?.languages.find((language) => language.tag === wanted)
    if (known) return known.name
    try {
      return new Intl.DisplayNames(undefined, { type: 'language' }).of(wanted) ?? wanted
    } catch {
      return wanted
    }
  }

  /** Voices installed for `language` (`''` is the Mac's own), best quality first, then by name. */
  voicesFor(language: string) {
    const code = codeOf(language || (this.lists?.language ?? ''))
    return (this.lists?.voices ?? []).filter((voice) => codeOf(voice.lang) === code)
  }

  openSettings(pane: SpeechOff) {
    this.bridge.openSettings(pane)
  }
}

const codeOf = (tag: string) => tag.split(/[-_]/)[0]!.toLowerCase()

/** `null` in a browser, on the phone, and in an app that can't ask macOS for Speech Recognition. */
export const macSpeech: MacSpeech | null = desktop?.speech ? new MacSpeech(desktop.speech) : null

/** The Mac's ears for dictation and push to talk, while Settings › Voice has them (it does until you choose the gateway's). */
export const dictationEars = (): OwnSpeech | null => (voicePreferences.dictation === '' ? macSpeech : null)
