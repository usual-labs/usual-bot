/**
 * The phone's microphone and speaker for the shared call and dictation engines, in place of a
 * browser's (`Web/src/model/voice/microphone.ts`, `callAudio.ts`). The sound itself is Swift's
 * (`modules/call-sound`), which goes on with the phone locked.
 */
import { File } from 'expo-file-system'
import type { CallMicrophone } from '@/model/voice/gatewayCall'
import { MicrophoneProblem, type MicrophoneOptions } from '@/model/voice/microphone'
import { speechRate } from '@/model/voice/pcm16'
import { stopwatch, watch } from '@/model/watch/watch'
import { native } from '../../modules/call-sound'
import { bytesOf } from './base64'

const off = 'The microphone is off for Usual Bot. Turn it on in Settings › Apps › Usual Bot, then try again.'

export class PhoneMicrophone {
  onPCM: ((pcm: Uint8Array) => void) | null = null
  onLevel: ((level: number) => void) | null = null
  level = 0
  /** Seconds of sound heard. */
  seconds = 0
  /** A browser's; the phone's player doesn't take one. */
  readonly context = null as unknown as AudioContext
  private isMuted = false
  private gaveUp = false
  private closed = false
  /** How many were opened. Swift has one at a time: opening another closed this one. */
  private static count = 0
  private readonly number: number
  private readonly listeners: Array<{ remove(): void }>

  private constructor(
    readonly cancelsEcho: boolean,
    number: number
  ) {
    this.number = number
    this.listeners = [
      native!.addListener('onHeard', ({ level, pcm }) => {
        this.level = level
        this.onLevel?.(level)
        if (pcm === '') return
        const bytes = bytesOf(pcm)
        this.seconds += bytes.length / 2 / speechRate
        this.onPCM?.(bytes)
      }),
      native!.addListener('onGaveUp', () => {
        this.gaveUp = true
      })
    ]
  }

  static async open(options: Pick<MicrophoneOptions, 'echoCancellation' | 'record'>): Promise<PhoneMicrophone> {
    if (!native) throw new MicrophoneProblem('This build can’t use the microphone. Install the newest Usual Bot.')
    if (!(await native.askMicrophone())) throw new MicrophoneProblem(off)
    const ms = stopwatch()
    const number = ++this.count
    const { cancelsEcho } = await native.open(options.echoCancellation, options.record)
    watch('mic.open', { ms: ms(), echo: cancelsEcho, records: options.record })
    return new PhoneMicrophone(cancelsEcho, number)
  }

  get muted() {
    return this.isMuted
  }

  set muted(muted: boolean) {
    this.isMuted = muted
    native?.setMuted(muted)
  }

  /** Swift starts it again by itself; `false` once that kept failing and the call should end. */
  keepListening(): boolean {
    return !this.gaveUp
  }

  /** The recording, when one was kept, as what a browser's would be. */
  async stop(): Promise<Blob | null> {
    const place = await this.end()
    if (!place) return null
    const file = new File(place)
    if (!file.exists) return null
    const bytes = await file.bytes()
    file.delete()
    return { size: bytes.length, type: 'audio/mp4', arrayBuffer: async () => bytes.buffer } as unknown as Blob
  }

  close() {
    void this.end().then((place) => {
      if (!place) return
      const file = new File(place)
      if (file.exists) file.delete()
    })
  }

  private async end(): Promise<string | null> {
    if (this.closed) return null
    this.closed = true
    this.onPCM = null
    this.onLevel = null
    for (const listener of this.listeners) listener.remove()
    return this.number === PhoneMicrophone.count ? native!.close() : null
  }
}

export const openPhoneMicrophone = (options: MicrophoneOptions): Promise<CallMicrophone> => PhoneMicrophone.open(options)

/** What kind of sound file it is, by how it starts: iOS reads a clip by its name's ending. */
export function clipType(clip: Uint8Array): string {
  const start = String.fromCharCode(...clip.subarray(0, 12))
  if (start.startsWith('RIFF')) return 'wav'
  if (start.startsWith('fLaC')) return 'flac'
  if (start.startsWith('OggS')) return 'ogg'
  if (start.slice(4, 8) === 'ftyp') return 'm4a'
  if (clip[0] === 0xff && ((clip[1] ?? 0) & 0xf6) === 0xf0) return 'aac'
  return 'mp3'
}

/** The Bot's voice, through the same engine as the microphone, which is what cancels its echo. */
export const phonePlayer = {
  get isSpeaking() {
    return native?.isSpeaking() ?? false
  },
  playPCM16(pcm: Uint8Array, rate: number) {
    native?.playPCM16(pcm, rate)
  },
  async playClip(clip: Uint8Array): Promise<boolean> {
    return (await native?.playClip(clip, clipType(clip))) ?? false
  },
  stopSpeaking() {
    native?.stopSpeaking()
  }
}
