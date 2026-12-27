/**
 * Port of `DeviceVoice` in UsualUI/Thread/ReadAloud.swift: reads with this device's own voice, at
 * the language, voice and speed chosen in Settings › Voice. The page plays it, as it does a call's.
 */
import { CallPlayer } from '@/model/voice/callAudio'
import { type VoicePreferences, voicePreferences } from '@/model/voice/callSettings'
import type { OwnSpeech } from '@/model/voice/ownSpeech'
import type { ReadingVoice } from '@/model/voice/readAloud'

/** The Mac makes sound many times faster than it plays: a long message waits its turn rather than fill the memory. */
const aheadSeconds = 20
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type Player = Pick<CallPlayer, 'playPCM16' | 'stopSpeaking' | 'isSpeaking' | 'queued'>

function openPlayer(): { player: Player; close: () => void } {
  const context = new AudioContext()
  return { player: new CallPlayer(context), close: () => void context.close().catch(() => undefined) }
}

export class OwnVoice implements ReadingVoice {
  /** Which reading is current: what's left of an earlier one isn't played. */
  private reading = 0
  private playing: ReturnType<typeof openPlayer> | null = null

  constructor(
    private readonly speech: OwnSpeech,
    private readonly preferences: Pick<VoicePreferences, 'language' | 'voice' | 'speed'> = voicePreferences,
    private readonly open: typeof openPlayer = openPlayer
  ) {}

  speak(sentences: string[], finished: () => void) {
    this.stop()
    void this.read(sentences, this.reading).then((whole) => {
      if (!whole) return
      this.close()
      finished()
    })
  }

  stop() {
    this.reading++
    if (!this.playing) return
    this.speech.hush()
    this.close()
  }

  private close() {
    this.playing?.player.stopSpeaking()
    this.playing?.close()
    this.playing = null
  }

  /** `false` once it's stopped. */
  private async read(sentences: string[], mine: number): Promise<boolean> {
    const { player } = (this.playing = this.open())
    const isCurrent = () => this.reading === mine
    const { language, voice, speed } = this.preferences
    for (const text of sentences) {
      while (isCurrent() && player.queued > aheadSeconds) await wait(500)
      if (!isCurrent()) return false
      await this.speech.say({ text, language: language || null, voice: voice || null, speed }, (pcm, rate) => {
        if (isCurrent()) player.playPCM16(pcm, rate)
      })
    }
    while (isCurrent() && player.isSpeaking) await wait(100)
    return isCurrent()
  }
}
