/**
 * Port of UsualUI/Thread/Dictation.swift and UsualUI/Thread/DictationGateway.swift.
 *
 * Through the gateway, the microphone is recorded in the page while the Bot's speech-to-text hears
 * it live, if the gateway streams; when you stop, the live words are final, or the recording is
 * uploaded. Where the device has ears of its own and Settings chose them (`ownEars`, Usual Bot
 * Desktop's), words come as you speak and work offline, and stop when you do, or when the
 * recognizer ends after about a minute (`ownDictation.ts`). Nothing falls back on its own, and a
 * failure says why.
 */
import { GatewayHTTPFailure } from '@/gateway/http'
import { Observable } from '@/model/observable'
import { GatewayJob, type OpenMicrophone } from '@/model/voice/dictationGateway'
import { Microphone, microphoneProblem, MicrophoneProblem } from '@/model/voice/microphone'
import { EarsOff, OwnTake } from '@/model/voice/ownDictation'
import { isQuietEnd, type HearingError, type OwnSpeech, type SpeechOff } from '@/model/voice/ownSpeech'
import { type GatewayTranscriber, transcriptionProblem } from '@/model/voice/transcription'
import { mergeWords } from '@/model/voice/utterances'

export { type OpenMicrophone, placingWords, showingWords } from '@/model/voice/dictationGateway'
export { mergeWords }

export type DictationState =
  | { kind: 'idle' }
  | { kind: 'starting' }
  | { kind: 'listening' }
  /** The recording is with the gateway; or this device's recognizer is finishing its last words. */
  | { kind: 'transcribing' }
  /** The microphone is off for the page, or speech recognition for the app; the message says where to turn it on. */
  | { kind: 'denied'; message: string; off?: SpeechOff }
  | { kind: 'failed'; message: string }

export class Dictation extends Observable {
  /** Dictation stops by itself after this long, and transcribes what it has. */
  static limitMs = 600_000
  /** The last seconds of `limit`, shown on the button. */
  static readonly countdown = 15
  /** One waveform bar per this long. */
  static readonly barIntervalMs = 70
  /** How long Send and push to talk wait for this device's last words before they take what there is. */
  static settleMs = 2_000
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
  private own: OwnTake | null = null
  private loudest = 0
  private lastBar = 0

  constructor(
    private readonly transcriber: () => GatewayTranscriber | null,
    private readonly openMicrophone: OpenMicrophone = (options) => Microphone.open(options),
    /** This device's own ears while Settings chose them; `null` for the gateway's. */
    private readonly ownEars: () => OwnSpeech | null = () => null
  ) {
    super()
  }

  /** Whose ears the next take has: `null` is the gateway's. */
  get ears(): OwnSpeech | null {
    return this.ownEars()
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

  /** Words are still to come, so the box mustn't send yet. */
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
    const own = this.ownEars()
    const transcriber = own ? null : this.transcriber()
    if (!own && !transcriber) return this.set({ kind: 'failed', message: 'Not connected to the gateway. Try again once it’s back.' })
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
    if (own) return this.startOwn(own, recording, current, write)
    const job = new GatewayJob(transcriber!, profile, after, current, write)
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
        (error: unknown) => this.recording === recording && this.refused(error)
      )
  }

  /** The microphone didn't start. */
  private refused(error: unknown) {
    this.dropSending()
    const denied = (error as { name?: string })?.name === 'NotAllowedError' || error instanceof MicrophoneProblem
    this.set(denied ? { kind: 'denied', message: microphoneProblem(error), off: 'microphone' } : { kind: 'failed', message: microphoneProblem(error) })
  }

  /**
   * Stops listening. The gateway now transcribes the recording. This device's words so far are
   * already in the box, which its final ones may still correct; `settling` waits for those, as Send
   * and push to talk do.
   */
  stop(settling = false) {
    if (this.state.kind === 'starting') {
      this.recording++
      this.own?.drop()
      this.own = null
      this.set({ kind: 'idle' })
      return this.settle()
    }
    if (this.state.kind !== 'listening') return
    if (this.own) this.finishOwn(this.own, settling)
    else this.finish()
  }

  // MARK: This device's ears

  private startOwn(ears: OwnSpeech, recording: number, current: () => string, write: (text: string) => void) {
    const isLatest = () => this.recording === recording
    const take = new OwnTake(ears, {
      // Once you stop, the final words may still correct the box, if it's as dictation left it: not
      // once it's sent or you've typed in it.
      words: (text) => {
        if (isLatest() && (this.isListening || current() === this.written)) write(mergeWords(this.prefix, text))
      },
      level: (level) => {
        if (isLatest()) this.hear(level)
      },
      ended: (error) => {
        if (isLatest()) this.ownEnded(take, error)
      },
      microphoneStopped: () => {
        if (!isLatest() || this.own !== take) return
        take.finish()
        this.failOwn(take.heardWords ? 'The microphone stopped. The words so far are kept.' : 'The microphone stopped.')
      }
    })
    this.own = take
    void take.begin(this.openMicrophone).then(
      () => {
        if (!isLatest() || this.own !== take || this.state.kind !== 'starting') return
        this.listenedSince = Date.now()
        this.set({ kind: 'listening' })
      },
      (error: unknown) => {
        if (!isLatest()) return
        this.own = null
        if (error instanceof EarsOff) {
          this.dropSending()
          return this.set({ kind: 'denied', message: error.message, off: error.off })
        }
        // The browser names what's wrong with a microphone; the rest is in words already.
        if ((error as Error).name !== 'Error' || error instanceof MicrophoneProblem) return this.refused(error)
        this.failOwn((error as Error).message)
      }
    )
  }

  private finishOwn(take: OwnTake, settling: boolean) {
    this.listenedUntil = Date.now()
    // Transcribing before the recognizer stops, as it may end at once.
    const waits = settling || this.sending !== null
    if (waits) this.set({ kind: 'transcribing' })
    take.finish()
    if (!waits) return this.endOwn()
    const { recording } = this
    setTimeout(() => {
      if (this.recording === recording && this.state.kind === 'transcribing') this.endOwn()
    }, Dictation.settleMs)
  }

  /** The recognizer is done: after about a minute, once you stopped, or because it can't. */
  private ownEnded(take: OwnTake, error: HearingError | null) {
    // Hearing nothing isn't worth a message.
    if (error && !isQuietEnd(error) && this.isListening) {
      return this.failOwn(take.heardWords ? `Dictation stopped: ${error.reason}` : 'Dictation isn’t available on this device right now.')
    }
    if (this.isActive) this.endOwn()
  }

  private endOwn() {
    this.own = null
    this.listenedUntil ??= Date.now()
    this.set({ kind: 'idle' })
    this.settle()
  }

  private failOwn(message: string) {
    this.own = null
    this.listenedUntil ??= Date.now()
    this.dropSending()
    this.set({ kind: 'failed', message })
  }

  // MARK: The end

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
    this.own?.drop()
    this.own = null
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
    if (this.own) {
      if (this.isListening) this.stop()
      this.own = null
    } else if (this.state.kind === 'listening') this.finish()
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
