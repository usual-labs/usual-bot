/**
 * Port of UsualUI/Thread/SpeechSession.swift and the on-device half of Dictation.swift: one
 * recording this device hears itself. The microphone goes to its recognizer, and the words come
 * back as you speak.
 */
import type { OpenMicrophone } from '@/model/voice/dictationGateway'
import { type HearingError, type OwnHearing, type OwnSpeech, type SpeechOff, speechOffText } from '@/model/voice/ownSpeech'
import { Utterances } from '@/model/voice/utterances'

/** Speech Recognition or the microphone is off for the app. */
export class EarsOff extends Error {
  constructor(readonly off: SpeechOff) {
    super(speechOffText(off))
  }
}

export interface OwnTakeEvents {
  /** Everything said so far, each time it changes. */
  words: (text: string) => void
  level: (level: number) => void
  /** The recognizer ended by itself, or after `finish`. */
  ended: (error: HearingError | null) => void
  /** Starting the microphone again kept failing. */
  microphoneStopped: () => void
}

export class OwnTake {
  /** Words arrived, so an error ends dictation rather than preventing it. */
  heardWords = false
  private readonly spoken = new Utterances()
  private microphone: Awaited<ReturnType<OpenMicrophone>> | null = null
  private hearing: OwnHearing | null = null
  private micWatch: ReturnType<typeof setInterval> | null = null
  private isOver = false

  constructor(
    private readonly ears: OwnSpeech,
    private readonly events: OwnTakeEvents
  ) {}

  /** Asks for what it needs, then listens. Fails with the words to show. */
  async begin(open: OpenMicrophone) {
    const off = await this.ears.allow()
    if (off) throw new EarsOff(off)
    // Stopped while macOS asked.
    if (this.isOver) return
    const microphone = await open({ echoCancellation: false, record: false })
    if (this.isOver) return microphone.close()
    this.microphone = microphone
    microphone.onLevel = this.events.level
    // The Mac's own language: the Language in Settings is for calls and voices.
    const hearing = this.ears.hear({ language: null, onDevice: true }, ({ words, endsUtterance, ended, error }) => {
      if (words) {
        this.heardWords = true
        this.events.words(this.spoken.adding(words, endsUtterance))
      }
      if (!ended) return
      this.isOver = true
      this.release()
      this.events.ended(error)
    })
    this.hearing = hearing
    microphone.onPCM = (pcm) => hearing.sound(pcm)
    const problem = await hearing.started
    if (problem) {
      this.drop()
      throw problem === 'permission' ? new EarsOff('speech') : new Error('Dictation isn’t available for your language right now.')
    }
    if (this.isOver) return
    this.micWatch = setInterval(() => {
      if (this.microphone?.keepListening?.() === false) this.events.microphoneStopped()
    }, 250)
  }

  /** Stops the microphone. The recognizer still gives its last words, then `ended`. */
  finish() {
    this.release()
    this.hearing?.finish()
  }

  /** Nothing more is heard, not even its last words. */
  drop() {
    this.isOver = true
    this.release()
    this.hearing?.stop()
  }

  private release() {
    if (this.micWatch) clearInterval(this.micWatch)
    this.micWatch = null
    this.microphone?.close()
    this.microphone = null
  }
}
