/**
 * Dictation with TinyASR, Telegram's own speech-to-text (Settings › Labs), in the shape of the gateway's
 * (`GatewayTranscriber`) so the shared `Dictation` runs it. What you say stays on the phone; the model for
 * its language is downloaded once.
 */
import { MicrophoneProblem } from '@/model/voice/microphone'
import type { GatewayTranscriber, TranscriptionStream } from '@/model/voice/transcription'
import { Observable } from '@/model/observable'
import { labs } from '@/model/settings/labs'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { native } from '../../modules/tiny-ears'
import { deviceLanguage } from './device'
import { tinyModel, voices } from './tinyModels'
import { TinyWords } from './tinyWords'

class TinyEars extends Observable {
  /** How much of the download is done, from 0 to 1; `null` while there's none. */
  share: number | null = null
  problem: string | null = null
  private done = 0

  constructor() {
    super()
    native?.addListener('onShare', ({ share }) => {
      if (this.share === null) return
      this.share = Math.min(1, (this.done + share * this.now) / this.bytes)
      this.changed()
    })
  }

  private now = 0

  /** This build has it. */
  get isHere() {
    return native !== null
  }

  /** The model for this phone's language; `null` when there's none. */
  get mine() {
    return tinyModel(deviceLanguage())
  }

  get bytes() {
    return voices.bytes + (this.mine?.model.bytes ?? 0)
  }

  private get files() {
    return this.mine ? [voices, this.mine.model] : []
  }

  /** It's what hears you now. */
  get isReady() {
    return labs.tinyDictation && native !== null && this.mine !== null && native.has(this.files.map(({ file }) => file))
  }

  turn(on: boolean) {
    labs.setTinyDictation(on)
    this.problem = null
    if (on) return void this.fetch()
    native?.stopFetching()
    void this.tidy()
    this.changed()
  }

  /** Downloads what's missing: at first, and once this phone speaks another language. */
  async fetch() {
    if (!native || this.share !== null || this.mine === null || this.isReady) return
    const ms = stopwatch()
    this.problem = null
    this.share = this.done = 0
    this.changed()
    try {
      for (const { file, url, sha256, bytes } of this.files) {
        this.now = bytes
        // Turned off between the two.
        if (!labs.tinyDictation) break
        if (!native.has([file])) await native.fetch(file, url, sha256)
        this.done += bytes
      }
      watch('tiny.fetched', { ms: ms() })
    } catch (error) {
      if (labs.tinyDictation) {
        watch('problem.tiny_fetch', { words: safeWords(error) })
        this.problem = 'It didn’t download. Check your connection.'
      }
    }
    this.share = null
    await this.tidy()
    this.changed()
  }

  /** Only what's in use stays on the phone. */
  private tidy() {
    return native?.keepOnly(labs.tinyDictation ? this.files.map(({ file }) => file) : [])
  }
}

export const tinyEars = new TinyEars()

let token = 0

class TinyStream {
  private readonly mine = ++token
  private readonly words = new TinyWords()
  private isOver = false
  private readonly listener = native!.addListener('onWords', ({ token, events }) => {
    if (token !== this.mine || this.isOver) return
    this.words.take(events)
    this.onWords(this.words.text)
  })

  constructor(private readonly onWords: (words: string) => void) {
    const { model, language } = tinyEars.mine!
    native!.open(this.mine, model.file, voices.file, language)
  }

  push(pcm: Uint8Array) {
    if (!this.isOver) native!.push(pcm)
  }

  async finish(): Promise<string> {
    const ms = stopwatch()
    try {
      this.words.take(await native!.finish())
      watch('dictation.last_words', { ms: ms(), any: this.words.text !== '' })
      return this.words.text
    } catch (error) {
      watch('problem.tiny_ears', { words: safeWords(error) })
      throw new MicrophoneProblem('TinyASR didn’t start. Turn it off and on again in Settings › Labs.')
    } finally {
      this.cancel()
    }
  }

  cancel() {
    if (this.isOver) return
    this.isOver = true
    this.listener.remove()
    // Another take may be listening already.
    if (token === this.mine) native!.close()
  }
}

export const tinyTranscriber = {
  stream: (_profile: string | null, onWords: (words: string) => void) => new TinyStream(onWords) as unknown as TranscriptionStream,
  warmUp() {},
  transcribe: async () => ''
} as unknown as GatewayTranscriber
