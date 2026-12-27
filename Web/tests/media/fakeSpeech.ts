/** This device's own ears and voice (`model/voice/ownSpeech.ts`), saying what a test says it heard. */
import type { Heard, OwnHearing, OwnSpeech, SpeechOff } from '@/model/voice/ownSpeech'

export class FakeHearing implements OwnHearing {
  heardBytes = 0
  finished = false
  stopped = false
  readonly started: Promise<'permission' | 'unavailable' | null>
  constructor(
    readonly options: { language: string | null; onDevice: boolean },
    private readonly tell: (heard: Heard) => void,
    problem: 'permission' | 'unavailable' | null
  ) {
    this.started = Promise.resolve(problem)
  }
  sound(pcm: Uint8Array) {
    this.heardBytes += pcm.length
  }
  finish() {
    this.finished = true
  }
  stop() {
    this.stopped = true
  }
  hears(words: string, endsUtterance = false) {
    if (!this.stopped) this.tell({ words, endsUtterance, ended: false, error: null })
  }
  ends(words = '', error: { domain: string; code: number; reason?: string } | null = null) {
    if (!this.stopped) this.tell({ words, endsUtterance: false, ended: true, error: error && { reason: 'It failed', ...error } })
  }
}

export class FakeSpeech implements OwnSpeech {
  isUndecided = false
  off: SpeechOff | null = null
  problem: 'permission' | 'unavailable' | null = null
  asked = 0
  hearings: FakeHearing[] = []
  said: Array<{ text: string; language: string | null; voice: string | null; speed: number }> = []
  hushed = 0
  private saying: { sound: (pcm: Uint8Array, rate: number) => void; done: () => void } | null = null

  get last() {
    return this.hearings.at(-1)!
  }
  async allow() {
    this.asked++
    this.isUndecided = false
    return this.off
  }
  hear(options: { language: string | null; onDevice: boolean }, heard: (heard: Heard) => void) {
    const hearing = new FakeHearing(options, heard, this.problem)
    this.hearings.push(hearing)
    return hearing
  }
  say(sentence: { text: string; language: string | null; voice: string | null; speed: number }, sound: (pcm: Uint8Array, rate: number) => void) {
    this.said.push(sentence)
    return new Promise<void>((done) => (this.saying = { sound, done }))
  }
  /** Gives the sentence being said some sound, and ends it. */
  finishSaying(bytes = 200) {
    const saying = this.saying
    this.saying = null
    saying?.sound(new Uint8Array(bytes), 22_050)
    saying?.done()
  }
  hush() {
    this.hushed++
    const saying = this.saying
    this.saying = null
    saying?.done()
  }
  languageName(tag: string | null) {
    return tag === 'sv-SE' ? 'Swedish (Sweden)' : 'English (United States)'
  }
}
