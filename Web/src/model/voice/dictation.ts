/**
 * Port of UsualUI/Thread/Dictation.swift and UsualUI/Thread/DictationGateway.swift, gateway only:
 * the web has no speech recognizer of its own (docs/agents/web.md › Not on the web), so every
 * recording goes to the Bot's speech-to-text on Hermes.
 *
 * The microphone is recorded in the page while the Bot's speech-to-text hears it live, if the
 * gateway streams; when you stop, the live words are final, or the recording is uploaded. Nothing
 * falls back on its own: there's nothing to fall back to, and the failure says why.
 */
import { GatewayHTTPFailure } from '@/gateway/http'
import { Observable } from '@/model/observable'
import { Microphone, microphoneProblem, MicrophoneProblem, type MicrophoneOptions } from '@/model/voice/microphone'
import { GatewayTranscriber, transcriptionProblem, type TranscriptionStream } from '@/model/voice/transcription'

export type DictationState =
  | { kind: 'idle' }
  | { kind: 'starting' }
  | { kind: 'listening' }
  /** The recording is with the gateway. */
  | { kind: 'transcribing' }
  /** The microphone is off for the page; the message says where to turn it on. */
  | { kind: 'denied'; message: string }
  | { kind: 'failed'; message: string }

/** The box's text with what was said after it. */
export function mergeWords(prefix: string, words: string): string {
  if (!words) return prefix
  if (!prefix) return words
  return /\s$/.test(prefix) ? prefix + words : `${prefix} ${words}`
}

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

export type OpenMicrophone = (options: MicrophoneOptions) => Promise<Pick<Microphone, 'onPCM' | 'onLevel' | 'seconds' | 'stop' | 'close'>>

export class Dictation extends Observable {
  /** Dictation stops by itself after this long, and transcribes what it has. */
  static limitMs = 600_000
  /** The last seconds of `limit`, shown on the button. */
  static readonly countdown = 15
  /** One waveform bar per this long. */
  static readonly barIntervalMs = 70
  /** More bars than the widest message box shows. */
  static readonly barCount = 240

  /** Every dictation listening or transcribing, so push to talk doesn't hear you twice (`pushToTalk.ts`). */
  static readonly active = new Set<Dictation>()

  state: DictationState = { kind: 'idle' }
  /** The microphone's recent loudness, 0…1, oldest first: the loudest of each `barInterval` while listening. It stays as it was once you stop. */
  levels: number[] = []
  /** Seconds before dictation stops by itself, in its last 15. */
  secondsLeft: number | null = null
  /** Words for screen readers, as the Mac's announcements. */
  announcement = ''
  /** The gateway couldn't transcribe the recording, which is kept to try again (`transcribeAgain`), where a second try can work. */
  retriable = false
  /** Send was pressed while dictating (`sendOnceHeard`): `true` to queue. */
  sending: boolean | null = null
  /** When this take began listening, not starting, and when it stopped: the timer. */
  listenedSince: number | null = null
  listenedUntil: number | null = null

  private submit: ((queueing: boolean) => void) | null = null
  private failed: GatewayJob | null = null

  /** Counts recordings. Only the latest may write to the box or end. */
  private recording = 0
  private box: { current: () => string; update: (text: string) => void } | null = null
  /** The box's text as dictation last left it. */
  private written = ''
  /** What the message box held when listening started; speech goes after it. */
  private prefix = ''
  private job: GatewayJob | null = null
  private loudest = 0
  private lastBar = 0

  constructor(
    private readonly transcriber: () => GatewayTranscriber | null,
    private readonly openMicrophone: OpenMicrophone = (options) => Microphone.open(options)
  ) {
    super()
  }

  get isListening() {
    return this.state.kind === 'listening' || this.state.kind === 'starting'
  }

  /** Listening or transcribing: the button belongs to dictation. */
  get isActive() {
    return this.isListening || this.state.kind === 'transcribing'
  }

  /** Seconds listened by `now`, held once listening stopped; `null` before it began. */
  listened(now = Date.now()): number | null {
    return this.listenedSince === null ? null : Math.max(0, ((this.listenedUntil ?? now) - this.listenedSince) / 1000)
  }

  /** Gateway words are still to come, so the box mustn't send yet. */
  get holdsSending() {
    return this.isActive
  }

  /**
   * Starts listening. `update` gets the box's whole new text each time the words change, and
   * `current` reads it. `profile` is the Bot whose speech-to-text hears you; `null` is the
   * gateway's own, for a room.
   */
  start(after: string, profile: string | null, current: () => string, update: (text: string) => void) {
    if (this.isActive) return
    const transcriber = this.transcriber()
    if (!transcriber) return this.set({ kind: 'failed', message: 'Not connected to the gateway. Try again once it’s back.' })
    this.discardKept()
    const recording = ++this.recording
    this.listenedSince = null
    this.listenedUntil = null
    this.prefix = after
    this.written = after
    this.levels = []
    this.loudest = 0
    this.announcement = ''
    const write = (text: string) => {
      if (this.recording === recording) this.written = text
      update(text)
    }
    this.box = { current, update: write }
    this.set({ kind: 'starting' })
    const job = new GatewayJob(transcriber, profile, after, current, write)
    void job
      .begin(this.openMicrophone, (level) => {
        if (this.job === job) this.hear(level)
      })
      .then(
        () => {
          if (this.recording !== recording || this.state.kind !== 'starting') {
            job.close() // Stopped while asking.
            return
          }
          this.job = job
          this.listenedSince = Date.now()
          this.set({ kind: 'listening' })
          job.limit = this.runDown(job)
        },
        (error: unknown) => {
          if (this.recording !== recording) return
          this.dropSending()
          const denied = (error as { name?: string })?.name === 'NotAllowedError' || error instanceof MicrophoneProblem
          this.set(denied ? { kind: 'denied', message: microphoneProblem(error) } : { kind: 'failed', message: microphoneProblem(error) })
        }
      )
  }

  /** Stops listening; the gateway now transcribes the recording. */
  stop() {
    if (this.state.kind === 'starting') {
      this.recording++
      this.set({ kind: 'idle' })
      return this.settle()
    }
    if (this.state.kind === 'listening') this.finish()
  }

  /**
   * Send while dictating: stops, and calls `submit` once the last words are in the box. A failure
   * or a refusal calls nothing: the words stay in the box, unsent. Cancelling and leaving drop it.
   */
  sendOnceHeard(queueing: boolean, submit: (queueing: boolean) => void) {
    if (this.sending !== null || !this.isActive) return
    this.sending = queueing
    this.submit = submit
    this.changed()
    this.stop()
  }

  /** The words are in: what Send waited for goes. */
  private settle() {
    const { sending, submit } = this
    this.dropSending()
    if (sending !== null) submit?.(sending)
  }

  private dropSending() {
    this.sending = null
    this.submit = null
  }

  /** Sends a kept recording to the gateway again. */
  transcribeAgain() {
    const job = this.failed
    if (!job || !this.retriable) return
    this.failed = null
    this.retriable = false
    this.job = job
    this.transcribe(job)
  }

  private discardKept() {
    this.failed?.close()
    this.failed = null
    this.retriable = false
  }

  private finish() {
    const job = this.job
    if (!job) return this.set({ kind: 'idle' })
    job.limit?.()
    this.secondsLeft = null
    this.listenedUntil = Date.now()
    this.transcribe(job)
  }

  /** The recording's words from the gateway, into the box; a failure keeps the recording. */
  private transcribe(job: GatewayJob) {
    this.set({ kind: 'transcribing' })
    job.work = job.transcript().then(
      (words) => {
        if (job.cancelled) return job.close()
        job.close()
        job.deliver(words)
        if (this.job !== job) return
        this.job = null
        this.set({ kind: 'idle' })
        this.settle()
      },
      (error: unknown) => {
        job.close()
        if (job.cancelled || job.detached || this.job !== job) return
        this.job = null
        this.dropSending()
        // Not one too long for the gateway: that fails the same way again.
        this.retriable = job.hasRecording && !(error instanceof MicrophoneProblem) && !(error instanceof GatewayHTTPFailure && error.status === 413)
        this.failed = this.retriable ? job : null
        this.set({ kind: 'failed', message: transcriptionProblem(error) })
      }
    )
  }

  /** Drops the recording, whether it's being heard or transcribed, and takes its words back out of the box if it's as dictation left it. */
  cancel() {
    this.recording++
    this.dropSending()
    const job = this.job
    if (job) {
      job.limit?.()
      job.cancelled = true
      job.close()
      this.job = null
    }
    this.secondsLeft = null
    if (this.box && this.written !== this.prefix && this.box.current() === this.written) this.box.update(this.prefix)
    this.set({ kind: 'idle' })
  }

  /** The box changed while dictation listened, and not by its words: you typed, or a message came back into it. Dictation stops rather than write over that, and the mic then adds after it. */
  boxChanged(text: string) {
    if (!this.isListening || text === this.written) return
    this.stop()
  }

  /** The box moves to another conversation or goes. Words still to come land in the draft they were for (`update` writes to it); a problem with them is then lost. */
  leave() {
    this.dropSending()
    this.discardKept()
    if (this.state.kind === 'listening') this.finish()
    else if (this.state.kind === 'starting') this.recording++
    if (this.job) this.job.detached = true
    this.job = null
    this.secondsLeft = null
    this.set({ kind: 'idle' })
  }

  /** Clears a denied or failed message. */
  dismissProblem() {
    if (this.isActive) return
    this.discardKept()
    this.set({ kind: 'idle' })
  }

  /** How loud the microphone is now, 0…1. */
  hear(level: number, now = performance.now()) {
    if (!this.isListening) return
    this.loudest = Math.max(this.loudest, level)
    if (now - this.lastBar < Dictation.barIntervalMs) return
    this.levels = [...this.levels, this.loudest].slice(-Dictation.barCount)
    this.loudest = 0
    this.lastBar = now
    this.changed()
  }

  /** The last seconds before the limit, then the stop. Returns what cancels it. */
  private runDown(job: GatewayJob): () => void {
    let ticker: ReturnType<typeof setInterval> | null = null
    const warn = setTimeout(() => {
      if (this.job !== job || this.state.kind !== 'listening') return
      this.announcement = 'Dictation stops in 15 seconds'
      const end = Date.now() + Dictation.countdown * 1000
      ticker = setInterval(() => {
        if (this.job !== job || this.state.kind !== 'listening') return clear()
        const left = (end - Date.now()) / 1000
        if (left <= 0) {
          clear()
          this.finish()
          return
        }
        this.secondsLeft = left
        this.changed()
      }, 250)
    }, Dictation.limitMs - Dictation.countdown * 1000)
    const clear = () => {
      clearTimeout(warn)
      if (ticker) clearInterval(ticker)
    }
    return clear
  }

  private set(state: DictationState) {
    this.state = state
    if (this.isActive) Dictation.active.add(this)
    else Dictation.active.delete(this)
    this.changed()
  }
}

/** One gateway recording and where its words go. `detached` once the box has moved on: the words still go to the draft they were for, and nothing is shown. */
class GatewayJob {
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
