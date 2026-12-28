/**
 * Dictation with the phone's own ears, in the shape of the gateway's (`GatewayTranscriber`), so the
 * shared `Dictation` runs either. What you say stays on the phone; only the words come out.
 */
import type { GatewayTranscriber, TranscriptionStream } from '@/model/voice/transcription'
import { MicrophoneProblem } from '@/model/voice/microphone'
import { mergeWords, Utterances } from '@/model/voice/utterances'
import { stopwatch, watch } from '@/model/watch/watch'
import { native } from '../../modules/call-sound'
import { deviceLanguage } from './device'

/** How long the last words get after you stop. */
const lastWordsMs = 1_500
/** Tokens apart from a call's, which counts from 1. */
let token = 1_000_000

class OnDeviceStream {
  private mine = 0
  /** Words of recognitions that ended by themselves while you talked on. */
  private before = ''
  private now = new Utterances()
  private over: (() => void) | null = null
  private isFinishing = false
  private readonly ms = stopwatch()
  private readonly listener = native?.addListener('onWords', ({ token, words, ended, closes, code }) => {
    if (token !== this.mine) return
    if (words !== '') {
      if (this.words === '') watch('dictation.first_words', { ms: this.ms() })
      this.now.adding(words, closes ?? false)
      this.onWords(this.words)
    }
    if (!ended) return
    if (this.isFinishing) return this.over?.()
    if (code !== null) watch('dictation.recognition_ended', { code })
    // A long pause ends one: listen on, after what there is.
    this.before = this.words
    this.now = new Utterances()
    this.hear()
  })

  constructor(private readonly onWords: (words: string) => void) {}

  private get words() {
    return mergeWords(this.before, this.now.text)
  }

  private hear() {
    this.mine = ++token
    if (!native?.hear(deviceLanguage(), true, this.mine)) watch('problem.dictation_language')
  }

  /** The recognition takes the sound by itself; the first of it only says the microphone is on. */
  push() {
    if (this.mine === 0) this.hear()
  }

  async finish(): Promise<string> {
    this.isFinishing = true
    const ms = stopwatch()
    await new Promise<void>((resolve) => {
      this.over = resolve
      setTimeout(resolve, lastWordsMs)
      if (this.mine === 0) resolve()
      else native?.finishHearing()
    })
    watch('dictation.last_words', { ms: ms(), any: this.words !== '' })
    this.cancel()
    return this.words
  }

  cancel() {
    if (this.listener === undefined) return
    this.mine = -1
    this.listener.remove()
  }
}

export const onDeviceTranscriber = {
  stream: (_profile: string | null, onWords: (words: string) => void) => new OnDeviceStream(onWords) as unknown as TranscriptionStream,
  warmUp() {},
  transcribe: async () => ''
} as unknown as GatewayTranscriber

/** Asks for speech recognition before the first dictation. */
export async function askToHear() {
  if (native && !(await native.askSpeech())) throw new MicrophoneProblem('Speech recognition is off for Usual Bot Trial. Turn it on in Settings › Apps › Usual Bot Trial, then try again.')
}
