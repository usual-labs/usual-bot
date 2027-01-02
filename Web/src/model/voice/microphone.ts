/**
 * The microphone for gateway dictation and calls: 16 kHz mono 16-bit PCM for the live streams, its
 * loudness, and (for dictation) a compressed recording to upload. The Mac records 16 kHz AAC; a
 * browser records what MediaRecorder makes (Opus in WebM, or AAC in MP4 on Safari), which Hermes's
 * own app uploads too and the gateway takes (`hermes_cli/web_routers/audio.py`). The PCM comes from
 * an AudioWorklet (`micTap.worklet.js`), which a browser runs only on a secure page, as it does the
 * microphone.
 */
import { chosenMicrophone } from '@/model/voice/callSettings'
import { floatToPCM16, levelOf, micDecibels, Resampler, speechRate } from '@/model/voice/pcm16'
import { MicWatch, NoiseFloor } from '@/model/voice/turnDetector'
// A file of its own, never inlined: the page's CSP doesn't let a worklet load from a data: URL.
import workletURL from '@/model/voice/micTap.worklet.js?url&no-inline'

export class MicrophoneProblem extends Error {}

/** Why the page can't have the microphone, in words; `null` when it can ask. */
export function microphoneUnavailable(): string | null {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return 'Usual Bot can’t use a microphone here.'
  }
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return 'Usual Bot can’t record from a microphone here.'
  if (typeof AudioWorkletNode === 'undefined') return 'Usual Bot can’t process the microphone’s sound here.'
  return null
}

/** What went wrong opening the microphone, in words. */
export function microphoneProblem(error: unknown): string {
  const name = (error as { name?: string } | null)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'The microphone is off for Usual Bot. Allow it in System Settings › Privacy & Security › Microphone, then try again.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone is connected.'
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'Another app is using the microphone, or macOS won’t let Usual Bot use it. Close that app or check System Settings › Privacy & Security › Microphone, then try again.'
  }
  if (error instanceof MicrophoneProblem) return error.message
  return `The microphone couldn’t start: ${(error as Error)?.message ?? String(error)}`
}


export interface MicrophoneOptions {
  /** Take out what the page plays from what the microphone hears, so you can talk over the Bot. */
  echoCancellation: boolean
  /** Keep a compressed recording to upload (dictation). */
  record: boolean
  /** The types to record in, best first; dictation's when left out. */
  recordingTypes?: readonly string[]
}

/** Audio types MediaRecorder may make, best first. */
const recordingTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']

export class Microphone {
  /** 16 kHz mono 16-bit PCM as it's heard; `null` while nothing takes it. */
  onPCM: ((pcm: Uint8Array) => void) | null = null
  /** The loudness of each batch, 0…1. */
  onLevel: ((level: number) => void) | null = null
  /** The latest loudness, 0…1 (0 while muted). */
  level = 0
  /** The same in dB, for telling a voice from the room. */
  decibels = NoiseFloor.silence
  muted = false
  /** Seconds of sound heard. */
  seconds = 0
  /** Whether the browser's echo cancellation is on. */
  readonly cancelsEcho: boolean
  readonly context: AudioContext
  private readonly watch = new MicWatch(performance.now() / 1000)
  private readonly resampler: Resampler
  private recorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private node: AudioWorkletNode | null = null
  private source: MediaStreamAudioSourceNode | null = null
  private closed = false

  private constructor(
    private stream: MediaStream,
    context: AudioContext,
    readonly recordingType: string | null
  ) {
    this.context = context
    this.resampler = new Resampler(context.sampleRate, speechRate)
    this.cancelsEcho = stream.getAudioTracks()[0]?.getSettings().echoCancellation === true
  }

  /** Asks for the microphone (the browser asks the person the first time) and starts listening. */
  static async open(options: MicrophoneOptions): Promise<Microphone> {
    const unavailable = microphoneUnavailable()
    if (unavailable) throw new MicrophoneProblem(unavailable)
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { ...chosenMicrophone(), echoCancellation: options.echoCancellation, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
    })
    const context = new AudioContext()
    try {
      const type = options.record && typeof MediaRecorder !== 'undefined' ? ((options.recordingTypes ?? recordingTypes).find((type) => MediaRecorder.isTypeSupported(type)) ?? '') : null
      const microphone = new Microphone(stream, context, type)
      await microphone.listen()
      if (type !== null) microphone.record(type)
      return microphone
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop())
      void context.close().catch(() => undefined)
      throw error
    }
  }

  private async listen() {
    await this.context.audioWorklet.addModule(workletURL)
    if (this.context.state === 'suspended') await this.context.resume().catch(() => undefined)
    this.source?.disconnect()
    this.node?.disconnect()
    this.source = this.context.createMediaStreamSource(this.stream)
    this.node = new AudioWorkletNode(this.context, 'usual-bot-tap', { numberOfInputs: 1, numberOfOutputs: 0 })
    this.node.port.onmessage = (event: MessageEvent<Float32Array>) => this.heard(event.data)
    this.source.connect(this.node)
  }

  private record(type: string) {
    this.recorder = new MediaRecorder(this.stream, type ? { mimeType: type } : undefined)
    this.recorder.ondataavailable = (event) => {
      if (event.data.size) this.chunks.push(event.data)
    }
    this.recorder.start(1_000)
  }

  private heard(samples: Float32Array) {
    if (this.closed) return
    this.watch.heardBuffer(performance.now() / 1000)
    this.decibels = this.muted ? NoiseFloor.silence : micDecibels(samples)
    const level = levelOf(this.decibels)
    this.level = level
    this.onLevel?.(level)
    if (this.muted) return
    const pcm = this.resampler.push(samples)
    this.seconds += pcm.length / speechRate
    if (pcm.length) this.onPCM?.(floatToPCM16(pcm))
  }

  /**
   * Starts the microphone again if it stopped under the call (the track ended or went silent).
   * `false` once that keeps failing and the call should end. Called on the call's loop.
   */
  keepListening(): boolean {
    const track = this.stream.getAudioTracks()[0]
    const running = !!track && track.readyState === 'live' && !track.muted && this.context.state === 'running'
    const action = this.watch.check(running || this.muted, performance.now() / 1000)
    if (action === 'giveUp') return false
    if (action === 'restart') void this.restart()
    return true
  }

  private async restart() {
    try {
      if (this.context.state !== 'running') await this.context.resume()
      const track = this.stream.getAudioTracks()[0]
      if (!track || track.readyState === 'ended') {
        const settings = track?.getSettings()
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: { ...chosenMicrophone(), echoCancellation: settings?.echoCancellation ?? true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
        await this.listen()
      }
    } catch {
      // The watch tries again, then gives up.
    }
  }

  /** Hears and records nothing until `resume()`. */
  pause() {
    this.muted = true
    this.stream.getAudioTracks().forEach((track) => (track.enabled = false))
    if (this.recorder?.state === 'recording') this.recorder.pause()
  }

  resume() {
    this.stream.getAudioTracks().forEach((track) => (track.enabled = true))
    if (this.recorder?.state === 'paused') this.recorder.resume()
    this.muted = false
  }

  /** What's recorded so far, to listen to while it's paused. */
  async soFar(): Promise<Blob | null> {
    const recorder = this.recorder
    if (recorder && recorder.state !== 'inactive') {
      const rest = new Promise((resolve) => recorder.addEventListener('dataavailable', resolve, { once: true }))
      recorder.requestData()
      await rest
    }
    return this.recorded()
  }

  private recorded(): Blob | null {
    if (!this.chunks.length) return null
    return new Blob(this.chunks, { type: (this.recordingType || this.chunks[0]!.type || 'audio/webm').split(';')[0] })
  }

  /** Stops the microphone; the recording, if one was kept, is complete. */
  async stop(): Promise<Blob | null> {
    const recorder = this.recorder
    this.recorder = null
    const finished =
      recorder && recorder.state !== 'inactive'
        ? new Promise<void>((resolve) => {
            recorder.onstop = () => resolve()
            recorder.stop()
          })
        : Promise.resolve()
    await finished
    this.close()
    return this.recorded()
  }

  /** Lets the microphone go, and the page's audio with it. */
  close() {
    if (this.closed) return
    this.closed = true
    this.onPCM = null
    this.onLevel = null
    if (this.recorder?.state === 'recording') this.recorder.stop()
    this.source?.disconnect()
    this.node?.disconnect()
    this.stream.getTracks().forEach((track) => track.stop())
    void this.context.close().catch(() => undefined)
  }
}

/** Why a call ended when `keepListening()` gave up. */
export const microphoneStopped = 'The microphone stopped and couldn’t start again. If a call or another app is using it, end that and call again.'
