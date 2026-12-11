/**
 * Port of UsualUI/Call/VoiceCall.swift, the on-device call the Mac's demo uses.
 *
 * The demo's call, standing in for UsualUI/Call/GatewayCall.swift as the Mac demo's on-device call
 * does: no microphone and no gateway. You "say" a question, the Bot thinks and answers in the
 * browser's voice (or silently where it has none), then listens again, so every state of the call
 * panel shows without a real gateway.
 */
import { Observable } from '@/model/observable'
import { callLevelCount, callLine, type CallEngine, type CallLine, type CallPhase } from '@/model/voice/callThread'
import type { ReadingVoice } from '@/model/voice/readAloud'

export const demoCallScript = {
  question: 'Can you check whether last night’s backup finished?',
  answer: 'It did. The backup finished at 3:12 this morning and restored cleanly in the test run. Disk space on db-1 is at 78 percent, so that’s the one to watch.'
}

export class DemoCall extends Observable implements CallEngine {
  phase: CallPhase = { kind: 'starting' }
  transcript: CallLine[] = []
  heard = ''
  levels: number[] = new Array<number>(callLevelCount).fill(0)
  private isMuted = false
  private timers: Array<ReturnType<typeof setTimeout>> = []
  private loop: ReturnType<typeof setInterval> | null = null
  private talking = false

  constructor(private readonly voice: ReadingVoice | null) {
    super()
  }

  get muted() {
    return this.isMuted
  }

  set muted(value: boolean) {
    this.isMuted = value
    this.changed()
  }

  async start() {
    if (this.phase.kind !== 'starting') return
    this.later(600, () => this.setPhase({ kind: 'listening' }))
    this.loop = setInterval(() => {
      const level = this.phase.kind === 'listening' && this.talking && !this.isMuted ? 0.35 + Math.random() * 0.5 : this.phase.kind === 'listening' && !this.isMuted ? Math.random() * 0.06 : 0
      this.levels = [...this.levels.slice(1), level]
      this.changed()
    }, 50)
    // Your words arrive as they would from a gateway that streams them.
    const words = demoCallScript.question.split(' ')
    this.later(1_400, () => (this.talking = true))
    words.forEach((_, index) => this.later(1_600 + index * 260, () => ((this.heard = words.slice(0, index + 1).join(' ')), this.changed())))
    const said = 1_600 + words.length * 260 + 900
    this.later(said, () => {
      this.talking = false
      this.heard = ''
      this.transcript = [callLine(true, demoCallScript.question)]
      this.setPhase({ kind: 'thinking' })
    })
    this.later(said + 1_500, () => {
      this.transcript = [...this.transcript, callLine(false, demoCallScript.answer)]
      this.setPhase({ kind: 'speaking' })
      const listen = () => {
        if (this.phase.kind === 'speaking') this.setPhase({ kind: 'listening' })
      }
      if (this.voice) this.voice.speak([demoCallScript.answer], listen)
      this.later(9_000, listen)
    })
  }

  end() {
    if (this.phase.kind === 'ended') return
    for (const timer of this.timers) clearTimeout(timer)
    if (this.loop) clearInterval(this.loop)
    this.voice?.stop()
    this.setPhase({ kind: 'ended' })
  }

  private later(ms: number, run: () => void) {
    this.timers.push(setTimeout(run, ms))
  }

  private setPhase(phase: CallPhase) {
    this.phase = phase
    this.changed()
  }
}
