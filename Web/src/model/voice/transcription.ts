/** Port of HermesKit/Voice/GatewayTranscription.swift. */
import { ApiFailure } from '@/api'
import type { GatewayHTTP } from '@/gateway/http'
import { GatewayHTTPFailure } from '@/gateway/http'
import { describeError, errorWords } from '@/gateway/errors'
import { macSpeech } from '@/model/voice/macSpeech'
import { base64, speechRate } from '@/model/voice/pcm16'
import { messageBytes, relayPath, RelayClose, type SocketFactory, type SocketLike } from '@/model/screen/socket'

/** What gateway speech is for: the words differ where they name it. */
export type SpeechUse = 'dictation' | 'call'

export interface VoiceServiceOptions {
  gatewayId: string
  http: () => GatewayHTTP | null
  makeSocket: SocketFactory
  isDemo?: boolean
}

/** `?profile=…`, or nothing for the gateway's own profile. */
export function profileQuery(profile: string | null | undefined): string {
  return profile ? `?profile=${encodeURIComponent(profile)}` : ''
}

/**
 * Speech to text on the gateway, with whatever provider the profile is set up with (Hermes's `stt`
 * settings): a whole recording uploaded (`POST /api/audio/transcribe`), or live words over
 * `/api/audio/transcribe-stream` where the gateway can stream. The page never asks for the voice
 * settings (`/api/audio/voice-config`): off the Webapp that answer carries provider keys.
 *
 * `profile` is the Bot whose settings transcribe; `null` is the gateway's own profile.
 */
export class GatewayTranscriber {
  /** Hermes refuses uploads over 25 MB. */
  static readonly maxUploadBytes = 25 * 1024 * 1024

  constructor(private readonly options: VoiceServiceOptions) {}

  /** The words in a recording. An empty string means no speech was heard. */
  async transcribe(audio: Uint8Array, mimeType: string, profile: string | null): Promise<string> {
    if (this.options.isDemo) {
      await new Promise((resolve) => setTimeout(resolve, 1_200))
      return 'Can you check whether last night’s backup finished?'
    }
    const http = this.options.http()
    if (!http) throw new ApiFailure(0, 'offline', errorWords.notConnected)
    const reply = await http<{ transcript?: string | null }>(`/api/audio/transcribe${profileQuery(profile)}`, {
      method: 'POST',
      body: { data_url: `data:${mimeType};base64,${base64(audio)}`, mime_type: mimeType }
    })
    return (reply?.transcript ?? '').trim()
  }

  /**
   * Live words while you speak. Push 16 kHz mono 16-bit PCM as it's recorded; `finish` gives the
   * transcript, or `null` when the gateway can't stream (the usual case: Hermes streams only with
   * `stt.streaming` on and an OpenAI, xAI or ElevenLabs provider), and the recording is uploaded
   * instead. Audio pushed before the socket opens waits for it.
   */
  stream(profile: string | null, onPartial: (words: string) => void): TranscriptionStream {
    if (this.options.isDemo) return new TranscriptionStream(() => null, onPartial)
    return new TranscriptionStream(
      () => this.options.makeSocket(relayPath(this.options.gatewayId, { path: '/api/audio/transcribe-stream', auth: 'ticket', query: { profile } })),
      onPartial
    )
  }

  /**
   * Asks the gateway to load its local speech model while you talk, so the transcript doesn't wait
   * for it (`/api/audio/stt-lease`; nothing for cloud providers). Best effort.
   */
  warmUp(lease: string, active: boolean, profile: string | null) {
    const http = this.options.http()
    if (this.options.isDemo || !http) return
    void http(`/api/audio/stt-lease${profileQuery(profile)}`, { method: 'POST', body: { lease, active } }).catch(() => undefined)
  }
}

/**
 * What to tell someone when gateway transcription fails, with the two refusals Hermes gives most in
 * plain words. A call where the device has ears of its own (`hasOwn`, Usual Bot Desktop) offers Use
 * On-device beside them, and they say so.
 */
export function transcriptionProblem(error: unknown, use: SpeechUse = 'dictation', hasOwn = macSpeech !== null): string {
  const offersOwn = use === 'call' && hasOwn
  if (use === 'call') {
    const unreachable = unreachableProblem(error, hasOwn)
    if (unreachable) return unreachable
  }
  if (error instanceof GatewayHTTPFailure) {
    const detail = failureDetail(error)
    if (/stt is disabled/i.test(detail)) return offersOwn ? 'Speech-to-text is off. Turn it on in Hermes, or use On-device.' : 'Speech-to-text is off on this gateway. Turn it on in Hermes to dictate.'
    if (/no stt provider/i.test(detail)) return offersOwn ? 'Hermes has no speech-to-text. Set one up there, or use On-device.' : 'This gateway has no speech-to-text set up. Set one up in Hermes to dictate.'
    // A route this Hermes doesn't have answers FastAPI's plain "Not Found".
    if (error.status === 404 && (!detail || detail === 'Not Found')) {
      if (offersOwn) return updateForCalls
      return use === 'call' ? 'Update Hermes on your gateway to use voice calls.' : 'Update Hermes on your gateway to use dictation.'
    }
    if (error.status === 413) return 'That recording is too long for the gateway.'
    if (detail) return `The gateway couldn’t transcribe that: ${detail}`
  }
  return `The gateway couldn’t transcribe that. ${describeError(error)}`
}

/** Said where a call can go on with the device's own speech. */
export const updateForCalls = 'Update Hermes to use Gateway calls, or use On-device.'

/** A call that loses its gateway says so, rather than the transport's own words. */
export function unreachableProblem(error: unknown, hasOwn = macSpeech !== null): string | null {
  if (error instanceof ApiFailure && (error.status === 0 || error.code === 'unreachable' || error.code === 'offline')) {
    return hasOwn ? 'Can’t reach your gateway. Use On-device, or try again when it’s back.' : 'Your gateway isn’t reachable, so the call can’t go on. Try again when it’s back.'
  }
  return null
}

/** The gateway's own words in a failure (FastAPI's `detail`), without our "(HTTP n)". */
export function failureDetail(error: GatewayHTTPFailure): string {
  const body = error.body as { detail?: unknown; message?: unknown } | string | null
  if (typeof body === 'string') return body.trim()
  const detail = body?.detail ?? body?.message
  return typeof detail === 'string' ? detail.trim() : ''
}

/** What the transcribe stream sends: JSON text frames. `error` is also how a gateway without live speech-to-text answers, at once. */
export type StreamMessage = { type: 'partial'; text: string } | { type: 'final'; transcript: string } | { type: 'error'; message: string } | { type: 'unknown' }

export function readStreamMessage(text: string): StreamMessage {
  try {
    const json = JSON.parse(text) as Record<string, unknown>
    const string = (value: unknown) => (typeof value === 'string' ? value : '')
    switch (json.type) {
      case 'partial':
        return { type: 'partial', text: string(json.text) }
      case 'final':
        return { type: 'final', transcript: string(json.transcript).trim() }
      case 'error':
        return { type: 'error', message: string(json.message) }
    }
  } catch {
    // Not JSON: nothing this understands.
  }
  return { type: 'unknown' }
}

/** One live transcription: audio in, partial words out, the final words at the end. */
export class TranscriptionStream {
  /** How long to wait for the final words after the recording ends. Hermes gives its provider 20 s. */
  static finishTimeoutMs = 30_000

  private socket: SocketLike | null = null
  private open = false
  private queued: Uint8Array[] = []
  private ended = false
  private settled = false
  private settle!: (words: string | null) => void
  private readonly result = new Promise<string | null>((resolve) => {
    this.settle = (words) => {
      if (this.settled) return
      this.settled = true
      resolve(words)
      this.close()
    }
  })

  constructor(
    connect: () => SocketLike | null,
    private readonly onPartial: (words: string) => void
  ) {
    const socket = connect()
    if (!socket) {
      this.settle(null)
      return
    }
    this.socket = socket
    socket.binaryType = 'arraybuffer'
    socket.onopen = () => {
      this.open = true
      socket.send(JSON.stringify({ sample_rate: speechRate }))
      for (const chunk of this.queued.splice(0)) socket.send(chunk)
      if (this.ended) socket.send(JSON.stringify({ eos: true }))
    }
    socket.onmessage = (event) => {
      const text = typeof event.data === 'string' ? event.data : new TextDecoder().decode(messageBytes(event.data) ?? new Uint8Array())
      const message = readStreamMessage(text)
      if (message.type === 'partial') this.onPartial(message.text)
      else if (message.type === 'final') this.settle(message.transcript)
      else if (message.type === 'error') this.settle(null)
    }
    socket.onclose = () => this.settle(null)
  }

  /** Adds recorded audio: 16 kHz mono 16-bit little-endian PCM, in any chunk size. */
  push(pcm: Uint8Array) {
    if (this.settled || this.ended || !pcm.length) return
    if (this.open) this.socket?.send(pcm)
    else this.queued.push(pcm)
  }

  /** Ends the recording and waits for the transcript; `null` if the stream couldn't give one. */
  finish(): Promise<string | null> {
    if (!this.ended) {
      this.ended = true
      if (this.open && !this.settled) this.socket?.send(JSON.stringify({ eos: true }))
      const timer = setTimeout(() => this.settle(null), TranscriptionStream.finishTimeoutMs)
      void this.result.then(() => clearTimeout(timer))
    }
    return this.result
  }

  /** Drops the recording and closes the socket. */
  cancel() {
    this.ended = true
    this.settle(null)
  }

  private close() {
    const socket = this.socket
    this.socket = null
    if (socket && socket.readyState <= 1) socket.close(RelayClose.normal)
  }
}
