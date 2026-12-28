/**
 * Port of UsualUI/Call/VoiceCall.swift: a call with the phone's own ears and voice. Nothing you say
 * leaves the phone but the words, which go to the Bot as a message; its reply is read out as it's
 * written. Two words over it cut it off.
 */
import { AppState } from 'react-native'
import { Observable } from '@/model/observable'
import { appleSpeed, type VoicePreferences, voicePreferences } from '@/model/voice/callSettings'
import { callLevelCount, callLine, replyText, type CallEngine, type CallLine, type CallPhase, type CallThread } from '@/model/voice/callThread'
import { SpokenReply } from '@/model/voice/spokenReply'
import { Utterances } from '@/model/voice/utterances'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { native as sound } from '../../modules/call-sound'
import { PhoneMicrophone, phonePlayer } from '../phone/microphone'

/** How long a pause ends what you're saying. */
const pauseMs = 1_100
const tickMs = 100
/** Failures in a row with the phone locked before the call says so and ends. */
const awayFailures = 3
/** Cancelled, asked to end, or nobody spoke: listening goes on. */
const quietEnds = new Set([216, 301, 1110])

export const endedWhileLocked = 'The call ended: the microphone stopped while the phone was locked.'

interface Heard {
  token: number
  words: string
  ended: boolean
  /** What you said before a pause is whole: the next words begin another sentence. */
  closes?: boolean
  domain: string | null
  code: number | null
}

interface PhoneEars {
  open(): Promise<PhoneMicrophone>
  askSpeech(): Promise<boolean>
  hear(language: string, onDevice: boolean, token: number): boolean
  onWords(listener: (heard: Heard) => void): { remove(): void }
  say(text: string, language: string, speed: number, voice: string | null): Promise<boolean>
}

const phoneEars: PhoneEars = {
  open: () => PhoneMicrophone.open({ echoCancellation: true, record: false }),
  askSpeech: () => sound!.askSpeech(),
  hear: (language, onDevice, token) => sound!.hear(language, onDevice, token),
  onWords: (listener) => sound!.addListener('onWords', listener),
  say: (text, language, speed, voice) => sound!.say(text, language, speed, voice)
}

/** Settings › Voice, and the call's own settings. Read as it goes: a change counts from the next sentence. */
export type Speaking = Pick<VoicePreferences, 'effectiveLanguage' | 'speed' | 'voice'>

export class OnDeviceCall extends Observable implements CallEngine {
  phase: CallPhase = { kind: 'starting' }
  transcript: CallLine[] = []
  heard = ''
  levels: number[] = new Array<number>(callLevelCount).fill(0)
  private isMuted = false
  private microphone: PhoneMicrophone | null = null
  private listener: { remove(): void } | null = null
  private loop: ReturnType<typeof setInterval> | null = null
  private pause: ReturnType<typeof setTimeout> | null = null
  /** Which recognition counts; what an earlier one still says doesn't. */
  private token = 0
  private isOnDevice = true
  private hearsIn = ''
  /** What this recognition heard: after a short pause its words start over. */
  private said = new Utterances()
  private failures = 0
  private reply = new SpokenReply()
  private replyStart: number | null = null
  private queue: string[] = []
  private isSaying = false
  /** Bumps when the Bot is cut off, so what's left of its voice is dropped. */
  private speechToken = 0
  private sent = stopwatch()

  constructor(
    readonly thread: CallThread,
    private readonly speaking: Speaking = voicePreferences,
    private readonly ears: PhoneEars = phoneEars
  ) {
    super()
  }

  get muted() {
    return this.isMuted
  }

  set muted(muted: boolean) {
    this.isMuted = muted
    if (this.microphone) this.microphone.muted = muted
    this.changed()
  }

  get cancelsEcho() {
    return this.microphone?.cancelsEcho ?? true
  }

  async start() {
    if (this.phase.kind !== 'starting') return
    try {
      const microphone = await this.ears.open()
      if (this.phase.kind !== 'starting') return microphone.close()
      this.microphone = microphone
      microphone.muted = this.isMuted
      if (!(await this.ears.askSpeech())) return this.fail('Speech recognition is off for Usual Bot Trial. Turn it on in Settings › Apps › Usual Bot Trial, then call again.')
    } catch (error) {
      return this.fail(error instanceof Error ? error.message : String(error))
    }
    // Hung up while iOS was asking.
    if ((this.phase as CallPhase).kind !== 'starting') return
    this.listener = this.ears.onWords((heard) => this.recognized(heard))
    this.setPhase({ kind: 'listening' })
    this.listen()
    this.loop = setInterval(() => this.tick(), tickMs)
  }

  end() {
    if (this.phase.kind === 'ended') return
    if (this.phase.kind !== 'failed') this.setPhase({ kind: 'ended' })
    this.stop()
  }

  private fail(message: string) {
    if (this.phase.kind === 'failed' || this.phase.kind === 'ended') return
    this.setPhase({ kind: 'failed', message })
    this.stop()
  }

  private stop() {
    if (this.loop) clearInterval(this.loop)
    if (this.pause) clearTimeout(this.pause)
    this.loop = null
    this.pause = null
    this.token++
    this.speechToken++
    this.listener?.remove()
    this.listener = null
    phonePlayer.stopSpeaking()
    this.microphone?.close()
    this.microphone = null
  }

  // MARK: Your turn

  private listen() {
    this.token++
    this.said = new Utterances()
    this.hearsIn = this.speaking.effectiveLanguage
    if (!this.ears.hear(this.hearsIn, this.isOnDevice, this.token)) this.fail('This iPhone can’t recognise speech in your language right now. Choose Gateway to talk anyway.')
  }

  private recognized({ token, words: latest, ended, closes = false, domain, code }: Heard) {
    if (token !== this.token || this.loop === null) return
    const words = latest === '' ? '' : this.said.adding(latest, closes)
    const heardWords = words !== '' || this.heard !== ''
    if (ended) {
      watch('call.recognition_end', { code, domain, on_device: this.isOnDevice, words: heardWords, away: AppState.currentState !== 'active' })
      const isFailure = code !== null && !heardWords && !(domain === 'kAFAssistantErrorDomain' && quietEnds.has(code))
      if (isFailure) {
        // A phone without the language's own model: Apple's servers, until the call ends.
        if (this.isOnDevice) this.isOnDevice = false
        else if (AppState.currentState !== 'active') {
          if (++this.failures >= awayFailures) return this.fail(endedWhileLocked)
        } else return this.fail(`Speech recognition couldn’t start (${code}). Turn on Dictation in Settings › General › Keyboard, or choose Gateway.`)
      } else this.failures = 0
    }
    if (words !== '' && words !== this.heard) this.hearWords(words)
    // It stops by itself after silence or about a minute.
    if (ended && (this.pause === null || this.heard === '')) this.listen()
  }

  private hearWords(words: string) {
    const isAnswering = this.phase.kind === 'speaking' || this.phase.kind === 'thinking'
    // One word may be the Bot's own echo. Not before your last words went: there's nothing to cut off.
    if (this.cancelsEcho && this.replyStart !== null && isAnswering && words.split(/\s+/).length >= 2) this.interrupt()
    if (this.heard === '') watch('call.turn_start', { engine: 'device' })
    this.heard = words
    if (this.pause) clearTimeout(this.pause)
    this.pause = setTimeout(() => this.finishSaying(), pauseMs)
    this.changed()
  }

  /** You paused: what you said goes, and it listens for the next thing. */
  private finishSaying() {
    this.pause = null
    const words = this.heard.trim()
    this.heard = ''
    this.listen()
    if (words === '') return
    if (!this.thread.canSend) return this.fail('The chat isn’t connected, so the call can’t go on. Try again when it’s back.')
    this.transcript = [...this.transcript, callLine(true, words)]
    this.setPhase({ kind: 'thinking' })
    void this.send(words)
  }

  private async send(words: string) {
    // A reply you cut off is still stopping; sent now, this would steer it instead.
    for (let tries = 0; tries < 30 && this.thread.isRunning; tries++) await new Promise((resolve) => setTimeout(resolve, 100))
    if (this.phase.kind !== 'thinking' || this.replyStart !== null) return
    this.thread.send(words)
    this.sent = stopwatch()
    watch('call.sent', { words: words.split(/\s+/).length })
    this.replyStart = this.thread.items.length
    this.reply = new SpokenReply()
  }

  // MARK: The reply

  private tick() {
    if (this.microphone && !this.microphone.keepListening()) return this.fail(AppState.currentState === 'active' ? 'The microphone stopped. End any other call that uses it, then call again.' : endedWhileLocked)
    const level = this.microphone?.level ?? 0
    this.levels = [...this.levels.slice(1), this.phase.kind === 'listening' && !this.isMuted ? level : 0]
    this.changed()
    // Another language: what's said from here on is heard in it.
    if (this.phase.kind === 'listening' && this.heard === '' && this.hearsIn !== this.speaking.effectiveLanguage) this.listen()
    if (this.replyStart === null || (this.phase.kind !== 'thinking' && this.phase.kind !== 'speaking')) return
    const done = !this.thread.isRunning
    this.queue.push(...this.reply.sentences(replyText(this.thread, this.replyStart), done))
    void this.sayNext()
    if (done && this.queue.length === 0 && !this.isSaying && !phonePlayer.isSpeaking) {
      this.replyStart = null
      watch('call.reply_done', { ms: this.sent() })
      this.setPhase({ kind: 'listening' })
      if (!this.cancelsEcho) this.listen()
    }
  }

  private async sayNext() {
    const sentence = this.isSaying ? undefined : this.queue.shift()
    if (sentence === undefined) return
    const token = this.speechToken
    if (this.phase.kind !== 'speaking') {
      watch('call.reply_first', { ms: this.sent() })
      // Taking turns: it would hear the Bot as you.
      if (!this.cancelsEcho) {
        this.token++
        this.heard = ''
        sound?.stopHearing()
      }
    }
    this.isSaying = true
    const last = this.transcript.at(-1)
    if (this.phase.kind === 'speaking' && last && !last.fromYou) this.transcript = [...this.transcript.slice(0, -1), { ...last, text: `${last.text} ${sentence}` }]
    else this.transcript = [...this.transcript, callLine(false, sentence)]
    this.setPhase({ kind: 'speaking' })
    await this.ears.say(sentence, this.speaking.effectiveLanguage, appleSpeed(this.speaking.speed), this.speaking.voice || null).catch((error: unknown) => watch('problem.voice', { words: safeWords(error) }))
    if (token !== this.speechToken) return
    this.isSaying = false
    void this.sayNext()
  }

  private interrupt() {
    watch('call.cut_in', { engine: 'device', ms: this.sent() })
    this.speechToken++
    phonePlayer.stopSpeaking()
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
