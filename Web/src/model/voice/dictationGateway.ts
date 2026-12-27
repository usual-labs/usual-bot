/**
 * Port of UsualUI/Thread/DictationGateway.swift: one recording the Bot's speech-to-text on Hermes
 * hears, live where the gateway streams, or uploaded once you stop.
 */
import { type Microphone, MicrophoneProblem, type MicrophoneOptions } from '@/model/voice/microphone'
import { GatewayTranscriber, type TranscriptionStream } from '@/model/voice/transcription'
import { mergeWords } from '@/model/voice/utterances'

export type OpenMicrophone = (options: MicrophoneOptions) => Promise<Pick<Microphone, 'onPCM' | 'onLevel' | 'seconds' | 'stop' | 'close'> & Partial<Pick<Microphone, 'keepListening'>>>

/**
 * The box with the live words after `prefix`, while it's as they last left it. Typed in since, it's
 * `null`: they'd write over that, and the final words go after the typing instead.
 */
export function showingWords(words: string, prefix: string, now: string, shown: string | null): string | null {
  if (now !== (shown ?? prefix)) return null
  return mergeWords(prefix, words)
}

/**
 * The box with the final words: in place of the live ones, which followed `prefix`, with anything
 * typed after them still after them; else after what's in it `now`, typing since you stopped
 * included. `null` when nothing was heard, or you typed among the live words.
 */
export function placingWords(words: string, prefix: string, now: string, shown: string | null): string | null {
  if (!words) return null
  if (shown === null) return mergeWords(now, words)
  if (!now.startsWith(shown)) return null
  const typed = now.slice(shown.length)
  // A longer last word was typed into the live words, not after them.
  if (typed && /[\p{L}\p{N}]/u.test(typed[0]!)) return null
  return mergeWords(prefix, words) + typed
}

/** One gateway recording and where its words go. `detached` once the box has moved on: the words still go to the draft they were for, and nothing is shown. */
export class GatewayJob {
  /** Lets the gateway load its local model while you speak (`stt-lease`). */
  private readonly lease = `usualbot:dictation:${crypto.randomUUID()}`
  private stream: TranscriptionStream | null = null
  private microphone: Awaited<ReturnType<OpenMicrophone>> | null = null
  /** The box as the live words last left it, if any came: the final words replace them. */
  private shown: string | null = null
  private leased = false
  detached = false
  cancelled = false
  limit: (() => void) | null = null
  work: Promise<void> | null = null
  /** The recording once stopped, kept in case the gateway fails to transcribe it. */
  private recorded: { bytes: Uint8Array<ArrayBuffer>; type: string } | null = null

  get hasRecording() {
    return this.recorded !== null
  }

  constructor(
    private readonly transcriber: GatewayTranscriber,
    private readonly profile: string | null,
    private readonly prefix: string,
    private readonly current: () => string,
    private readonly update: (text: string) => void
  ) {}

  /** Opens the stream and starts the microphone. */
  async begin(open: OpenMicrophone, onLevel: (level: number) => void) {
    const stream = this.transcriber.stream(this.profile, (words) => {
      if (!words || this.cancelled) return
      const text = showingWords(words, this.prefix, this.current(), this.shown)
      if (text === null) return
      this.shown = text
      this.update(text)
    })
    try {
      const microphone = await open({ echoCancellation: false, record: true })
      microphone.onPCM = (pcm) => stream.push(pcm)
      microphone.onLevel = onLevel
      this.microphone = microphone
      this.stream = stream
    } catch (error) {
      stream.cancel()
      throw error
    }
    this.transcriber.warmUp(this.lease, true, this.profile)
    this.leased = true
  }

  /** The live words if the stream gave them, else the uploaded recording's. */
  async transcript(): Promise<string> {
    if (this.recorded) return this.upload(this.recorded)
    const microphone = this.microphone
    const recording = await microphone?.stop()
    const words = await this.stream?.finish()
    if (typeof words === 'string') return words
    if (this.cancelled) return ''
    // Stopped as it started: nothing to hear.
    if (!microphone || microphone.seconds < 0.3 || !recording) return ''
    if (recording.size > GatewayTranscriber.maxUploadBytes) throw new MicrophoneProblem('That recording is too long for the gateway.')
    this.recorded = { bytes: new Uint8Array(await recording.arrayBuffer()), type: recording.type || 'audio/webm' }
    return this.upload(this.recorded)
  }

  private upload(recording: { bytes: Uint8Array<ArrayBuffer>; type: string }): Promise<string> {
    return this.transcriber.transcribe(recording.bytes, recording.type, this.profile)
  }

  /** Puts the words in the box. */
  deliver(words: string) {
    const text = placingWords(words, this.prefix, this.current(), this.shown)
    if (text !== null) this.update(text)
  }

  /** Done with the recording: the stream, the lease and the microphone go. */
  close() {
    this.stream?.cancel()
    this.microphone?.close()
    if (this.leased) {
      this.leased = false
      this.transcriber.warmUp(this.lease, false, this.profile)
    }
  }
}
