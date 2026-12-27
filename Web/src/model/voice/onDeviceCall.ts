/**
 * Port of UsualUI/Call/VoiceCall.swift.
 *
 * A call with this device's own ears and voice: what you say is sent as a message when you pause,
 * and the reply is read aloud as it's written. Speak while it talks to cut it off. The microphone
 * and the speakers are the page's, as in a Gateway call, so the browser's echo cancelling lets you
 * talk over the Bot.
 */
import { Observable } from '@/model/observable'
import { CallPlayer } from '@/model/voice/callAudio'
import { type VoicePreferences, voicePreferences } from '@/model/voice/callSettings'
import { callLevelCount, callLine, replyText, type CallEngine, type CallLine, type CallPhase, type CallThread } from '@/model/voice/callThread'
import { CallWatch, wordCount, type CallEar, type CallNotice } from '@/model/voice/callWatch'
import type { CallMicrophone } from '@/model/voice/gatewayCall'
import { Microphone, microphoneProblem, microphoneStopped, type MicrophoneOptions } from '@/model/voice/microphone'
import { type Heard, type HearingError, isQuietEnd, type OwnHearing, type OwnSpeech, speechOffText } from '@/model/voice/ownSpeech'
import { SpokenReply } from '@/model/voice/spokenReply'
import { NoiseFloor } from '@/model/voice/turnDetector'
import { watch } from '@/model/watch/watch'

/** How long a pause ends what you're saying. */
const pauseMs = 1_100
const tickMs = 100

export interface OnDeviceCallOptions {
  thread: CallThread
  speech: OwnSpeech
  /** Settings › Voice, and the call's own settings. Read as it goes: a change counts from the next sentence. */
  speaking?: Pick<VoicePreferences, 'language' | 'speed' | 'voice' | 'subscribe'>
  openMicrophone?: (options: MicrophoneOptions) => Promise<CallMicrophone>
  /** Plays the Bot's voice; made on the microphone's context when not given. */
  makePlayer?: (context: AudioContext) => Pick<CallPlayer, 'isSpeaking' | 'playPCM16' | 'stopSpeaking'>
}

/** What follows a recognition that ended: listen again, move off the device, or give up. */
export type AfterRecognition = { then: 'listenAgain' } | { then: 'useServer' } | { then: 'fail'; message: string }

/**
 * Silence and cancelling end a recognition quietly, and so does any error once words came. Anything
 * else is a recognizer that can't run (on a Mac without the language's speech model,
 * `kLSRErrorDomain` 300): listening again would only fail again, at once.
 */
export function afterRecognition(error: HearingError | null, heardWords: boolean, onDevice: boolean): AfterRecognition {
  if (!error || heardWords || isQuietEnd(error)) return { then: 'listenAgain' }
  if (onDevice) return { then: 'useServer' }
  return { then: 'fail', message: `Speech recognition couldn’t start (${error.reason}). Turn on Dictation in System Settings › Keyboard, or pick another language.` }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export class OnDeviceCall extends Observable implements CallEngine {
  phase: CallPhase = { kind: 'starting' }
  transcript: CallLine[] = []
  heard = ''
  levels: number[] = new Array<number>(callLevelCount).fill(0)
  notice: CallNotice | null = null
  private isMuted = false
  private readonly speaking: NonNullable<OnDeviceCallOptions['speaking']>
  private microphone: CallMicrophone | null = null
  private player: ReturnType<NonNullable<OnDeviceCallOptions['makePlayer']>> | null = null
  private hearing: OwnHearing | null = null
  /** Which recognition counts; what an earlier one still says doesn't. */
  private listenToken = 0
  /** Recognition stays on the device until it fails to start there. */
  private onDevice = true
  private language: string
  private pause: ReturnType<typeof setTimeout> | null = null
  private loop: ReturnType<typeof setInterval> | null = null
  private unsubscribe: (() => void) | null = null
  private reply = new SpokenReply()
  /** Sentences waiting to be spoken. */
  private queue: string[] = []
  private isSaying = false
  /** Bumps when the Bot is cut off, so what's left of its voice is dropped. */
  private speechToken = 0
  /** Where the reply to your last words starts in the chat. */
  private replyStart: number | null = null
  /** The room's quiet, to tell sound with no words from no sound at all. */
  private readonly floor = new NoiseFloor()
  private readonly listening = new CallWatch()
  private readonly started = performance.now()
  private sentAt: number | null = null
  private turns = 0
  /** The loudest sound since you were last heard, for the diagnostics. */
  private loudest = NoiseFloor.silence

  constructor(private readonly options: OnDeviceCallOptions) {
    super()
    this.speaking = options.speaking ?? voicePreferences
    this.language = this.speaking.language
  }

  get thread() {
    return this.options.thread
  }

  get muted() {
    return this.isMuted
  }

  set muted(muted: boolean) {
    this.isMuted = muted
    if (this.microphone) this.microphone.muted = muted
    this.changed()
  }

  /** A turn is the recognizer's words: there are none until it hears some. */
  get ear(): CallEar {
    return this.heard === '' ? 'waiting' : 'hearing'
  }

  /** Whether you can talk over the Bot: without echo cancellation the call takes turns. */
  get cancelsEcho() {
    return this.microphone?.cancelsEcho ?? true
  }

  /** The language it listens for, by name. */
  get hearingLanguage() {
    return this.options.speech.languageName(this.speaking.language || null)
  }

  async start() {
    if (this.phase.kind !== 'starting') return
    const off = await this.options.speech.allow()
    if (this.phase.kind !== 'starting') return
    if (off) return this.fail(speechOffText(off), 'permission')
    const open = this.options.openMicrophone ?? ((options: MicrophoneOptions) => Microphone.open(options))
    try {
      const microphone = await open({ echoCancellation: true, record: false })
      if ((this.phase as CallPhase).kind !== 'starting') return microphone.close()
      this.microphone = microphone
      microphone.muted = this.isMuted
      // The speed is in the voice already: the player's stays 1.
      this.player = this.options.makePlayer?.(microphone.context) ?? new CallPlayer(microphone.context)
    } catch (error) {
      if ((this.phase as CallPhase).kind !== 'starting') return
      return this.fail(microphoneProblem(error), 'microphone')
    }
    this.microphone.onPCM = (pcm) => this.hearing?.sound(pcm)
    this.unsubscribe = this.speaking.subscribe(() => this.settingsChanged())
    this.setPhase({ kind: 'listening' })
    this.listen()
    this.loop = setInterval(() => this.tick(), tickMs)
  }

  end() {
    if (this.phase.kind === 'ended') return
    if (this.phase.kind !== 'failed') watch('call.end', { engine: 'on_device', s: Math.round(this.now), turns: this.turns })
    this.setPhase({ kind: 'ended' })
    this.stop()
  }

  /** Ends the call with `message` on it; `reason` is for the diagnostics, never words. */
  private fail(message: string, reason: string) {
    if (this.isOver) return
    watch('call.fail', { engine: 'on_device', reason, s: Math.round(this.now) })
    this.setPhase({ kind: 'failed', message })
    this.stop()
  }

  private get isOver() {
    return this.phase.kind === 'failed' || this.phase.kind === 'ended'
  }

  private get now() {
    return (performance.now() - this.started) / 1000
  }

  private stop() {
    if (this.loop) clearInterval(this.loop)
    this.loop = null
    this.endPause()
    this.unsubscribe?.()
    this.unsubscribe = null
    this.stopHearing()
    this.speechToken++
    this.options.speech.hush()
    this.player?.stopSpeaking()
    this.microphone?.close()
    this.microphone = null
  }

  /** The language changed in the settings: listen in the new one. */
  private settingsChanged() {
    if (this.speaking.language === this.language) return
    this.language = this.speaking.language
    this.onDevice = true
    if (this.phase.kind === 'listening') this.listen()
  }

  // MARK: Listening

  private listen() {
    this.stopHearing()
    const token = this.listenToken
    const hearing = this.options.speech.hear({ language: this.language || null, onDevice: this.onDevice }, (heard) => {
      if (token === this.listenToken) this.recognized(heard)
    })
    this.hearing = hearing
    void hearing.started.then((problem) => {
      if (!problem || token !== this.listenToken) return
      this.fail(problem === 'permission' ? speechOffText('speech') : 'Speech recognition isn’t available on this device right now.', `recognizer_${problem}`)
    })
  }

  private stopHearing() {
    this.listenToken++
    this.hearing?.stop()
    this.hearing = null
  }

  private recognized({ words, ended, error }: Heard) {
    if (this.isOver) return
    if (ended && error) {
      watch('call.recognition_end', { domain: error.domain, code: error.code, on_device: this.onDevice })
      const next = afterRecognition(error, words !== '' || this.heard !== '', this.onDevice)
      if (next.then === 'fail') return this.fail(next.message, `recognizer_${error.code}`)
      // No model for the language on this Mac: Apple's servers, until the call ends or the language changes.
      if (next.then === 'useServer') this.onDevice = false
    }
    if (words !== '' && words !== this.heard) this.hearWords(words)
    // The recognizer stops after silence or about a minute: listen again.
    if (ended && (this.pause === null || this.heard === '')) this.listen()
  }

  private hearWords(words: string) {
    // A couple of words while the Bot talks is you cutting in, not its own echo. Not while your last
    // words wait to be sent: there's nothing to cut off yet.
    const isAnswering = this.phase.kind === 'speaking' || this.phase.kind === 'thinking'
    if (this.cancelsEcho && this.replyStart !== null && isAnswering && wordCount(words) >= 2) this.interrupt()
    if (this.heard === '' && this.phase.kind === 'listening') {
      this.turns++
      this.listening.turnStarted()
      if (this.notice === 'notHeard') this.notice = null
      watch('call.turn.start', { floor: whole(this.floor.decibels) })
    }
    this.heard = words
    this.endPause()
    this.pause = setTimeout(() => this.finishSaying(), pauseMs)
    this.changed()
  }

  private endPause() {
    if (this.pause) clearTimeout(this.pause)
    this.pause = null
  }

  /** You paused: send what you said and listen for the next thing. */
  private finishSaying() {
    this.pause = null
    const words = this.heard.trim()
    this.heard = ''
    this.listen()
    if (words === '') return this.changed()
    if (!this.thread.canSend) return this.fail('The chat disconnected. Call again when it’s back.', 'chat_disconnected')
    watch('call.words', { count: wordCount(words) })
    this.listening.turnEnded(wordCount(words))
    this.notice = null
    this.transcript = [...this.transcript, callLine(true, words)]
    this.setPhase({ kind: 'thinking' })
    void this.send(words)
  }

  private async send(words: string) {
    // A reply you cut off is still stopping; sending now would steer it instead.
    for (let tries = 0; tries < 30 && this.thread.isRunning; tries++) await wait(100)
    if (this.phase.kind !== 'thinking' || this.replyStart !== null) return
    this.thread.send(words, true)
    this.sentAt = this.now
    this.replyStart = this.thread.items.length
    this.reply = new SpokenReply()
  }

  // MARK: Speaking

  /** Ten times a second: picks up new sentences of the reply and notices when it's done. */
  tick() {
    if (this.microphone && !this.microphone.keepListening()) return this.fail(microphoneStopped, 'microphone_stopped')
    const level = this.microphone?.level ?? 0
    this.watchSilence(this.microphone?.decibels ?? NoiseFloor.silence)
    this.levels = [...this.levels.slice(1), this.phase.kind === 'listening' && !this.isMuted ? level : 0]
    this.changed()
    if (this.replyStart === null || (this.phase.kind !== 'thinking' && this.phase.kind !== 'speaking')) return
    const done = !this.thread.isRunning
    this.queue.push(...this.reply.sentences(replyText(this.thread, this.replyStart), done))
    this.speakNext()
    if (!done || this.queue.length || this.isSaying || this.player?.isSpeaking) return
    this.replyStart = null
    this.setPhase({ kind: 'listening' })
    // Taking turns: the Bot is done, so listen again from a clean start.
    if (!this.cancelsEcho) this.listen()
  }

  /**
   * Sound and no words for a while says so: the recognizer may not know the language you speak, or
   * not hear you well enough.
   */
  private watchSilence(decibels: number) {
    if (this.phase.kind !== 'listening' || this.isMuted) return this.listening.pause()
    const { now } = this
    const isSound = this.floor.isSound(decibels)
    this.floor.add(decibels, now)
    if (this.heard !== '' || this.pause !== null) {
      this.loudest = NoiseFloor.silence
      return this.listening.pause()
    }
    this.loudest = Math.max(this.loudest, decibels)
    const raised = this.listening.waiting(isSound, now)
    if (!raised) return
    this.notice = raised
    watch('call.notice', { kind: raised, floor: whole(this.floor.decibels), loudest: whole(this.loudest), on_device: this.onDevice })
  }

  private speakNext() {
    if (this.isSaying) return
    const sentence = this.queue.shift()
    if (sentence === undefined) return
    // Taking turns: stop listening so the Bot's voice isn't heard as yours.
    if (this.phase.kind !== 'speaking' && !this.cancelsEcho) {
      this.stopHearing()
      this.endPause()
      this.heard = ''
    }
    this.isSaying = true
    if (this.sentAt !== null) watch('call.reply.first', { ms: Math.round((this.now - this.sentAt) * 1000) })
    this.sentAt = null
    const last = this.transcript.at(-1)
    if (this.phase.kind === 'speaking' && last && !last.fromYou) this.transcript = [...this.transcript.slice(0, -1), { ...last, text: `${last.text} ${sentence}` }]
    else this.transcript = [...this.transcript, callLine(false, sentence)]
    this.setPhase({ kind: 'speaking' })
    const token = this.speechToken
    const { language, voice, speed } = this.speaking
    void this.options.speech
      .say({ text: sentence, language: language || null, voice: voice || null, speed }, (pcm, rate) => {
        if (token === this.speechToken) this.player?.playPCM16(pcm, rate)
      })
      .then(() => {
        if (token !== this.speechToken) return
        this.isSaying = false
        this.speakNext()
      })
  }

  /** You spoke over the Bot: stop its voice and its turn, and listen. */
  private interrupt() {
    watch('call.cut_in', { engine: 'on_device' })
    this.speechToken++
    this.options.speech.hush()
    this.player?.stopSpeaking()
    this.queue = []
    this.isSaying = false
    this.replyStart = null
    if (this.thread.isRunning) this.thread.stop()
    this.setPhase({ kind: 'listening' })
  }

  private setPhase(phase: CallPhase) {
    this.phase = phase
    this.changed()
  }
}

const whole = (decibels: number | null) => (decibels === null ? null : Math.round(decibels))
