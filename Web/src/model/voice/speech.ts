/** Port of HermesKit/Voice/GatewaySpeech.swift. */
import { ApiFailure } from '@/api'
import { GatewayHTTPFailure } from '@/gateway/http'
import { errorWords, describeError } from '@/gateway/errors'
import { macSpeech } from '@/model/voice/macSpeech'
import { decodeDataURL, PCMJoiner } from '@/model/voice/pcm16'
import { failureDetail, profileQuery, unreachableProblem, updateForCalls, type VoiceServiceOptions } from '@/model/voice/transcription'
import { messageBytes, relayPath, RelayClose, type SocketLike } from '@/model/screen/socket'

/** A whole clip of speech, as the gateway's `data:` URL held it. */
export interface SpokenClip {
  audio: Uint8Array
  mimeType: string
}

/** What the speak stream gives back. */
export type SpeechEvent =
  /** The audio's format: 16-bit little-endian mono PCM at this rate. */
  | { type: 'start'; sampleRate: number }
  /** Whole samples, however the gateway cut its frames. */
  | { type: 'pcm'; pcm: Uint8Array }
  /** Everything said has been sent. */
  | { type: 'end' }
  /** No audio could be made this way; use `GatewaySpeaker.speak`. */
  | { type: 'fallback' }

/** The speak stream's JSON text frames. Hermes streams at 24 kHz unless the provider says otherwise. */
export function readSpeechMessage(text: string): SpeechEvent | null {
  try {
    const json = JSON.parse(text) as { type?: unknown; sample_rate?: unknown }
    if (json.type === 'start') return { type: 'start', sampleRate: typeof json.sample_rate === 'number' && json.sample_rate > 0 ? json.sample_rate : 24_000 }
    if (json.type === 'end') return { type: 'end' }
    if (json.type === 'fallback') return { type: 'fallback' }
  } catch {
    // Not JSON: nothing this understands.
  }
  return null
}

/**
 * Text to speech on the gateway, with whatever provider the profile is set up with (Hermes's `tts`
 * settings): sentences streamed in and 16-bit PCM streamed back over `/api/audio/speak-stream`, or
 * one whole clip from `POST /api/audio/speak`. Voice and speed are the gateway's; neither route
 * takes them. `profile` is the Bot whose voice speaks; `null` is the gateway's own profile.
 */
export class GatewaySpeaker {
  constructor(private readonly options: VoiceServiceOptions) {}

  get isDemo() {
    return this.options.isDemo === true
  }

  /** `text` spoken as one clip, usually MP3. */
  async speak(text: string, profile: string | null): Promise<SpokenClip> {
    const http = this.options.http()
    if (!http) throw new ApiFailure(0, 'offline', errorWords.notConnected)
    const reply = await http<{ data_url?: string; mime_type?: string }>(`/api/audio/speak${profileQuery(profile)}`, { method: 'POST', body: { text } })
    const decoded = reply?.data_url ? decodeDataURL(reply.data_url) : null
    if (!decoded || !decoded.bytes.length) throw new Error(errorWords.invalidResponse)
    return { audio: decoded.bytes, mimeType: reply.mime_type ?? (decoded.type || 'audio/mpeg') }
  }

  /**
   * A reply spoken as it's written: `say` each sentence, then `done`. Its events give the audio;
   * `fallback` means the gateway couldn't stream (or the socket wouldn't open), and the sentences
   * should go to `speak` instead.
   */
  stream(profile: string | null, onEvent: (event: SpeechEvent) => void): SpeechStream {
    if (this.isDemo) return new SpeechStream(() => null, onEvent)
    return new SpeechStream(() => this.options.makeSocket(relayPath(this.options.gatewayId, { path: '/api/audio/speak-stream', auth: 'ticket', query: { profile } })), onEvent)
  }

  /** Keeps the gateway's local voice loaded while a call is on (`/api/audio/tts-lease`; nothing for cloud providers). Best effort. */
  warmUp(lease: string, active: boolean, profile: string | null) {
    const http = this.options.http()
    if (this.isDemo || !http) return
    void http(`/api/audio/tts-lease${profileQuery(profile)}`, { method: 'POST', body: { lease, active } }).catch(() => undefined)
  }
}

/** What to tell someone when the gateway can't speak, in the words dictation's failures use. */
export function speechProblem(error: unknown, hasOwn = macSpeech !== null): string {
  const unreachable = unreachableProblem(error, hasOwn)
  if (unreachable) return unreachable
  if (error instanceof GatewayHTTPFailure) {
    const detail = failureDetail(error)
    if (/no tts provider/i.test(detail)) return hasOwn ? 'Hermes has no text-to-speech. Set one up there, or use On-device.' : 'This gateway has no text-to-speech set up. Set one up in Hermes to talk to your Bots.'
    if (error.status === 404 && (!detail || detail === 'Not Found')) return hasOwn ? updateForCalls : 'Update Hermes on your gateway to use voice calls.'
    if (detail) return `The gateway couldn’t speak the reply: ${detail}`
  }
  return `The gateway couldn’t speak the reply. ${describeError(error)}`
}

/** One reply's speech: sentences in, audio out. */
export class SpeechStream {
  private socket: SocketLike | null = null
  private open = false
  private outgoing: string[] = []
  private over = false
  private heardAudio = false
  private readonly joiner = new PCMJoiner()

  constructor(
    connect: () => SocketLike | null,
    private readonly onEvent: (event: SpeechEvent) => void
  ) {
    const socket = connect()
    if (!socket) {
      queueMicrotask(() => this.finish({ type: 'fallback' }))
      return
    }
    this.socket = socket
    socket.binaryType = 'arraybuffer'
    socket.onopen = () => {
      this.open = true
      for (const frame of this.outgoing.splice(0)) socket.send(frame)
    }
    socket.onmessage = (event) => {
      if (this.over) return
      if (typeof event.data === 'string') {
        const message = readSpeechMessage(event.data)
        if (!message) return
        this.joiner.reset()
        if (message.type === 'start') this.onEvent(message)
        else this.finish(message)
        return
      }
      const bytes = messageBytes(event.data)
      if (!bytes) return
      this.heardAudio = true
      const pcm = this.joiner.add(bytes)
      if (pcm.length) this.onEvent({ type: 'pcm', pcm: pcm.slice() })
    }
    // A socket that closed before any audio is a gateway that can't stream; after some, the speech is over.
    socket.onclose = () => {
      if (!this.over) this.finish(this.heardAudio ? { type: 'end' } : { type: 'fallback' })
      this.over = true
    }
  }

  /** Adds a sentence to say. */
  say(text: string) {
    this.send(JSON.stringify({ text }))
  }

  /** No more sentences: the stream ends once they're spoken. */
  done() {
    this.send(JSON.stringify({ done: true }))
  }

  /** Cuts it off: nothing more is said. */
  stop() {
    this.send(JSON.stringify({ stop: true }))
    this.over = true
    this.close()
  }

  private send(frame: string) {
    if (this.over || !this.socket) return
    if (this.open) this.socket.send(frame)
    else this.outgoing.push(frame)
  }

  private finish(event: SpeechEvent) {
    if (this.over) return
    this.over = true
    this.onEvent(event)
    this.close()
  }

  private close() {
    const socket = this.socket
    this.socket = null
    if (socket && socket.readyState <= 1) socket.close(RelayClose.normal)
  }
}
