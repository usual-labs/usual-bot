/**
 * Port of UsualUI/Call/GatewayCall.swift.
 *
 * A call through the Bot's own speech providers on Hermes (its `stt` and `tts` settings, the
 * `chained` voice mode): the page hears when you start and stop talking, the gateway turns what you
 * said into words, the words go to the chat as a message, and the reply comes back in the gateway's
 * voice, sentence by sentence as it's written. Speak over it to cut it off. Your voice leaves the
 * device, and the providers may bill the gateway's owner.
 */
import { Observable } from '@/model/observable'
import { CallPlayer } from '@/model/voice/callAudio'
import { callLevelCount, callLine, replyText, type CallEngine, type CallLine, type CallPhase, type CallThread } from '@/model/voice/callThread'
import { Microphone, microphoneProblem, microphoneStopped, type MicrophoneOptions } from '@/model/voice/microphone'
import { judgePCM16, speechRate, wav } from '@/model/voice/pcm16'
import { speechProblem, type GatewaySpeaker, type SpeechStream } from '@/model/voice/speech'
import { SpokenReply } from '@/model/voice/spokenReply'
import { transcriptionProblem, type GatewayTranscriber, type TranscriptionStream } from '@/model/voice/transcription'
import { TurnDetector } from '@/model/voice/turnDetector'
import { thisDevice } from '@/lib/desktop'

/** What a call needs of the microphone; a fake in tests. */
export type CallMicrophone = Pick<Microphone, 'onPCM' | 'level' | 'muted' | 'cancelsEcho' | 'keepListening' | 'close'> & { readonly context: AudioContext }

export interface GatewayCallOptions {
  thread: CallThread
  /** The Bot whose speech hears and answers you. */
  profile: string | null
  transcriber: GatewayTranscriber
  speaker: GatewaySpeaker
  openMicrophone?: (options: MicrophoneOptions) => Promise<CallMicrophone>
  /** Plays the Bot's voice; made on the microphone's context when not given. */
  makePlayer?: (context: AudioContext) => Pick<CallPlayer, 'isSpeaking' | 'playPCM16' | 'playClip' | 'stopSpeaking'>
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export class GatewayCall extends Observable implements CallEngine {
  phase: CallPhase = { kind: 'starting' }
  transcript: CallLine[] = []
  /** What the gateway has heard of your turn so far, when it can stream words. */
  heard = ''
  levels: number[] = new Array<number>(callLevelCount).fill(0)
  private isMuted = false

  private microphone: CallMicrophone | null = null
  private player: ReturnType<NonNullable<GatewayCallOptions['makePlayer']>> | null = null
  private readonly tap = new TurnTap()
  private readonly detector = new TurnDetector()
  private loop: ReturnType<typeof setInterval> | null = null
  /** The turn being transcribed, between the end of your words and the message. */
  private hearing: { cancelled: boolean } | null = null
  private turn: TranscriptionStream | null = null
  private readonly lease = `usualbot:call:${crypto.randomUUID()}`
  private readonly started = performance.now()

  // The reply being spoken.
  private replyStart: number | null = null
  private reply = new SpokenReply()
  private speech: SpeechStream | null = null
  /** Bumps when the reply's speech is cut off, so its leftover events count for nothing. */
  private speechToken = 0
  /** The reply's sentences, kept for `/api/audio/speak` if the stream can't say them. */
  private sentences: string[] = []
  private sentDone = false
  private speechOver = false

  constructor(private readonly options: GatewayCallOptions) {
    super()
  }

  get thread() {
    return this.options.thread
  }

  get muted() {
    return this.isMuted
  }

  set muted(value: boolean) {
    this.isMuted = value
    if (this.microphone) this.microphone.muted = value
    this.changed()
  }

  /** Whether you can talk over the Bot: without echo cancellation the call takes turns. */
  get cancelsEcho() {
    return this.microphone?.cancelsEcho ?? true
  }

  async start() {
    if (this.phase.kind !== 'starting') return
    const open = this.options.openMicrophone ?? ((options: MicrophoneOptions) => Microphone.open(options))
    try {
      const microphone = await open({ echoCancellation: true, record: false })
      if (this.phase.kind !== 'starting') return microphone.close()
      this.microphone = microphone
      microphone.muted = this.isMuted
      this.player = this.options.makePlayer?.(microphone.context) ?? new CallPlayer(microphone.context)
    } catch (error) {
      return this.setPhase({ kind: 'failed', message: microphoneProblem(error) })
    }
    this.microphone.onPCM = (pcm) => this.tap.add(pcm)
    const { transcriber, speaker, profile } = this.options
    transcriber.warmUp(this.lease, true, profile)
    speaker.warmUp(this.lease, true, profile)
    this.setPhase({ kind: 'listening' })
    this.loop = setInterval(() => this.tick(), 50)
  }

  end() {
    if (this.phase.kind === 'ended') return
    this.setPhase({ kind: 'ended' })
    this.stop()
  }

  private fail(message: string) {
    this.setPhase({ kind: 'failed', message })
    this.stop()
  }

  private stop() {
    if (this.loop) clearInterval(this.loop)
    this.loop = null
    if (this.hearing) this.hearing.cancelled = true
    this.turn?.cancel()
    this.stopSpeech()
    this.microphone?.close()
    this.microphone = null
    this.tap.end()
    const { transcriber, speaker, profile } = this.options
    transcriber.warmUp(this.lease, false, profile)
    speaker.warmUp(this.lease, false, profile)
  }

  // MARK: The loop

  /** Twenty times a second: your loudness for turns, and the reply's new sentences. */
  tick() {
    if (this.microphone && !this.microphone.keepListening()) return this.fail(microphoneStopped)
    const level = this.microphone?.level ?? 0
    this.levels = [...this.levels.slice(1), this.phase.kind === 'listening' && !this.isMuted ? level : 0]
    this.listen(level)
    this.feedReply()
    this.changed()
  }

  private get now() {
    return (performance.now() - this.started) / 1000
  }

  private listen(level: number) {
    if (!this.microphone) return
    const kind = this.phase.kind
    if (kind === 'listening' && !this.hearing) {
      const event = this.detector.heard(level, this.now)
      if (event === 'started') this.beginTurn()
      else if (event === 'ended') this.endTurn()
    } else if (kind === 'thinking' || kind === 'speaking') {
      // Without echo cancellation the microphone hears the Bot: take turns instead.
      if (!this.microphone.cancelsEcho || this.hearing) return
      if (this.detector.heard(level, this.now) === 'started') this.interrupt()
    }
  }

  // MARK: Your turn

  private beginTurn() {
    const turn = this.options.transcriber.stream(this.options.profile, (words) => {
      if (this.phase.kind !== 'listening') return
      this.heard = words
      this.detector.heardWords(this.now)
      this.changed()
    })
    this.turn = turn
    this.tap.begin(turn)
  }

  /** You stopped talking: the gateway's words for it become the next message. */
  private endTurn() {
    const audio = this.tap.end()
    const turn = this.turn
    if (!turn) return
    this.turn = null
    this.setPhase({ kind: 'thinking' })
    const hearing = { cancelled: false }
    this.hearing = hearing
    void this.words(turn, audio).then(
      async (words) => {
        if (hearing.cancelled) return
        await this.send(words)
        // Until it's sent, nothing you say cuts in: there's no reply to cut off yet.
        if (this.hearing === hearing) this.hearing = null
      },
      (error: unknown) => {
        if (this.hearing === hearing) this.hearing = null
        if (!hearing.cancelled) this.fail(transcriptionProblem(error, 'call'))
      }
    )
  }

  /** The stream's final words, or else the turn uploaded. */
  private async words(turn: TranscriptionStream, audio: Uint8Array): Promise<string> {
    const words = await turn.finish()
    if (typeof words === 'string') return words
    // Under 0.3 s is a noise, not words.
    if (audio.length < (speechRate * 2 * 3) / 10) return ''
    return this.options.transcriber.transcribe(wav(audio), 'audio/wav', this.options.profile)
  }

  private async send(words: string) {
    this.heard = ''
    this.detector.reset()
    if (!words) return this.setPhase({ kind: 'listening' })
    // A reply you cut off is still stopping; sending now would steer it instead.
    for (let tries = 0; tries < 30 && this.thread.isRunning; tries++) await wait(100)
    if (this.phase.kind !== 'thinking') return
    if (!this.thread.canSend) return this.fail('The chat isn’t connected, so the call can’t go on. Try again when it’s back.')
    this.transcript = [...this.transcript, callLine(true, words)]
    this.thread.send(words)
    this.replyStart = this.thread.items.length
    this.detector.startAfter = TurnDetector.bargeInAfter
    this.reply = new SpokenReply()
    this.sentences = []
    this.sentDone = false
    this.speechOver = false
    this.changed()
  }

  // MARK: The reply

  private feedReply() {
    const kind = this.phase.kind
    if (this.replyStart === null || (kind !== 'thinking' && kind !== 'speaking')) return
    const done = !this.thread.isRunning
    const fresh = this.reply.sentences(replyText(this.thread, this.replyStart), done)
    if (fresh.length) {
      const speech = this.speech ?? this.openSpeech()
      for (const sentence of fresh) {
        this.sentences.push(sentence)
        speech.say(sentence)
        // One line per reply: the first sentence starts it.
        const last = this.transcript[this.transcript.length - 1]
        if (this.sentences.length > 1 && last && !last.fromYou) {
          this.transcript = [...this.transcript.slice(0, -1), { ...last, text: `${last.text} ${sentence}` }]
        } else {
          this.transcript = [...this.transcript, callLine(false, sentence)]
        }
      }
    }
    if (!done) return
    if (!this.sentDone) {
      this.sentDone = true
      this.speech?.done()
      if (!this.speech) this.speechOver = true
    }
    if (this.speechOver && this.player?.isSpeaking !== true) this.replyFinished()
  }

  private openSpeech(): SpeechStream {
    const token = ++this.speechToken
    let rate = 24_000
    // Until the reply is heard to be a voice, its audio waits here to be checked.
    let held: Uint8Array[] = []
    let heldBytes = 0
    let checked = false
    const flush = () => {
      const joined = join(held, heldBytes)
      held = []
      heldBytes = 0
      return joined
    }
    const speech = this.options.speaker.stream(this.options.profile, (event) => {
      if (token !== this.speechToken) return
      switch (event.type) {
        case 'start':
          rate = event.sampleRate
          held = []
          heldBytes = 0
          checked = false
          return
        case 'pcm': {
          if (checked) return this.play(event.pcm, rate)
          held.push(event.pcm)
          heldBytes += event.pcm.length
          // A fifth of a second is enough to tell.
          if (heldBytes < Math.floor(rate / 5) * 2) return
          const audio = flush()
          const voice = this.check(audio)
          if (voice === null) return
          this.play(audio, rate)
          checked = voice
          return
        }
        case 'end': {
          if (heldBytes) {
            const audio = flush()
            if (this.check(audio) === null) return
            this.play(audio, rate)
          }
          this.speechOver = true
          return
        }
        case 'fallback':
          void this.speakClips(token)
      }
    })
    this.speech = speech
    return speech
  }

  private play(pcm: Uint8Array, rate: number) {
    if (this.phase.kind === 'thinking') this.setPhase({ kind: 'speaking' })
    this.player?.playPCM16(pcm, rate)
  }

  /**
   * `true` if the audio is a voice, `false` if too quiet to tell, and `null`, with the call
   * stopped, if it's noise: garbled audio is never played loud into someone's ear.
   */
  private check(pcm: Uint8Array): boolean | null {
    const verdict = judgePCM16(pcm)
    if (verdict === 'speech') return true
    if (verdict === 'quiet') return false
    this.fail('The gateway’s voice came back as noise, so the call stopped it. Try again, or check the text-to-speech settings in Hermes.')
    return null
  }

  /** The stream couldn't speak: each sentence as a clip instead, waiting for the ones still being written. */
  private async speakClips(token: number) {
    let next = 0
    while (token === this.speechToken) {
      if (next < this.sentences.length) {
        const sentence = this.sentences[next++]!
        try {
          const clip = await this.options.speaker.speak(sentence, this.options.profile)
          if (token !== this.speechToken) return
          if (this.phase.kind === 'thinking') this.setPhase({ kind: 'speaking' })
          if (!(await this.player?.playClip(clip.audio))) return this.fail(`The gateway’s voice came back in a format ${thisDevice ? 'Usual Bot' : 'this browser'} can’t play.`)
        } catch (error) {
          if (token === this.speechToken) this.fail(speechProblem(error))
          return
        }
      } else if (this.sentDone) {
        this.speechOver = true
        return
      } else {
        await wait(100)
      }
    }
  }

  private replyFinished() {
    this.stopSpeech()
    this.replyStart = null
    this.detector.reset()
    this.detector.startAfter = TurnDetector.listenAfter
    this.setPhase({ kind: 'listening' })
  }

  private stopSpeech() {
    this.speechToken++
    this.speech?.stop()
    this.speech = null
    this.player?.stopSpeaking()
  }

  /** You spoke over the Bot: stop its voice and its turn, and hear you out. */
  private interrupt() {
    this.stopSpeech()
    this.replyStart = null
    if (this.thread.isRunning) this.thread.stop()
    this.detector.startAfter = TurnDetector.listenAfter
    this.setPhase({ kind: 'listening' })
    // The detector already counts you as talking; what you said so far is in the pre-roll.
    this.beginTurn()
  }

  private setPhase(phase: CallPhase) {
    this.phase = phase
    this.changed()
  }
}

function join(parts: Uint8Array[], length: number): Uint8Array {
  const out = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/**
 * The microphone's PCM on its way to a turn: the last moment before you started is kept, so a
 * turn begins with your first word, not after it.
 */
export class TurnTap {
  /** Half a second of 16 kHz 16-bit audio. */
  static readonly prerollBytes = 16_000
  private preroll: Uint8Array[] = []
  private prerollLength = 0
  private recorded: Uint8Array[] = []
  private recordedLength = 0
  private turn: Pick<TranscriptionStream, 'push'> | null = null

  add(pcm: Uint8Array) {
    if (this.turn) {
      this.recorded.push(pcm)
      this.recordedLength += pcm.length
      this.turn.push(pcm)
      return
    }
    this.preroll.push(pcm)
    this.prerollLength += pcm.length
    while (this.prerollLength - (this.preroll[0]?.length ?? 0) >= TurnTap.prerollBytes) this.prerollLength -= this.preroll.shift()!.length
  }

  /** Starts sending to `turn`, with what came just before. */
  begin(turn: Pick<TranscriptionStream, 'push'>) {
    const preroll = join(this.preroll, this.prerollLength)
    const kept = preroll.subarray(Math.max(0, preroll.length - TurnTap.prerollBytes))
    this.turn = turn
    this.recorded = [kept]
    this.recordedLength = kept.length
    this.preroll = []
    this.prerollLength = 0
    turn.push(kept)
  }

  /** Stops sending, and gives the turn's audio. */
  end(): Uint8Array {
    this.turn = null
    const audio = join(this.recorded, this.recordedLength)
    this.recorded = []
    this.recordedLength = 0
    return audio
  }
}
