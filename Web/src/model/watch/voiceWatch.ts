/**
 * Every step of a call, dictation and the microphone, for the trials' log. The engines
 * (`model/voice`) don't know: this goes in front of the browser's own calls and the engines'
 * starts, once. Never what was said, nor a microphone's name.
 */
import type { CallEngine } from '@/model/voice/callThread'
import { CallPlayer } from '@/model/voice/callAudio'
import { DemoCall } from '@/model/voice/demoCall'
import { Dictation } from '@/model/voice/dictation'
import { GatewayCall } from '@/model/voice/gatewayCall'
import { LiveCall } from '@/model/voice/liveCall'
import { OnDeviceCall } from '@/model/voice/onDeviceCall'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'

/** Calls and dictation under way: a microphone opened again meanwhile is one that stopped. */
let active = 0
let opened = 0

function watchPhases(call: CallEngine, engine: string) {
  const all = stopwatch()
  let phase = ''
  let since = stopwatch()
  let turns = 0
  active++
  opened = 0
  watch('call.started', { engine })
  const level = setInterval(() => {
    const levels = call.levels
    watch('call.level', { phase, level: Math.round((levels.reduce((sum, value) => sum + value, 0) / Math.max(1, levels.length)) * 100) / 100, peak: Math.round(Math.max(0, ...levels) * 100) / 100, muted: call.muted || null })
  }, 1_000)
  const changed = () => {
    const next = call.phase
    if (next.kind === phase) return
    watch('call.phase', { phase: next.kind, from: phase || null, after_ms: since() })
    // From the end of your words to the Bot's voice.
    if (phase === 'thinking' && next.kind === 'speaking') watch('call.turn', { turn: ++turns, wait_ms: since() })
    since = stopwatch()
    phase = next.kind
    if (next.kind !== 'ended' && next.kind !== 'failed') return
    clearInterval(level)
    stop()
    active--
    watch(next.kind === 'failed' ? 'problem.call' : 'call.ended', { engine, ms: all(), turns, words: next.kind === 'failed' ? safeWords(next.message) : null })
  }
  const stop = call.subscribe(changed)
  changed()
}

function watchDictation(dictation: Dictation) {
  const all = stopwatch()
  let state = 'idle'
  active++
  opened = 0
  const stop = dictation.subscribe(() => {
    const next = dictation.state
    if (next.kind === state) return
    watch('dictation', { state: next.kind, ears: dictation.ears ? 'own' : 'gateway', from: state, ms: all(), words: next.kind === 'failed' || next.kind === 'denied' ? safeWords(next.message) : null })
    state = next.kind
    if (next.kind !== 'idle' && next.kind !== 'failed' && next.kind !== 'denied') return
    end()
  })
  let over = false
  const end = () => {
    if (over) return
    over = true
    stop()
    active--
  }
  // Refused before it changed anything.
  setTimeout(() => state === 'idle' && end(), 5_000)
}

/** Runs `before` as each instance starts. */
function beforeStart<T extends object>(type: { prototype: T }, before: (instance: T) => void): () => void {
  const prototype = type.prototype as { start: (...values: unknown[]) => unknown }
  const start = prototype.start
  prototype.start = function (this: T, ...values: unknown[]) {
    before(this)
    return start.apply(this, values)
  }
  return () => {
    prototype.start = start
  }
}

function watchMicrophone(): () => void {
  const devices = navigator.mediaDevices
  if (!devices?.getUserMedia) return () => undefined
  const real = devices.getUserMedia.bind(devices)
  devices.getUserMedia = async (constraints) => {
    const ms = stopwatch()
    const again = active > 0 && opened > 0
    watch('mic.asked', { again: again || null })
    try {
      const stream = await real(constraints)
      const track = stream.getAudioTracks()[0]
      if (track) {
        opened++
        const { sampleRate, echoCancellation, noiseSuppression, autoGainControl, channelCount } = track.getSettings()
        watch('mic.opened', { ms: ms(), rate: sampleRate, channels: channelCount, echo: echoCancellation === undefined ? null : String(echoCancellation), noise: noiseSuppression, gain: autoGainControl })
        if (again) watch('sound.restarted')
        track.addEventListener('ended', () => watch('mic.ended', { ms: ms() }))
        track.addEventListener('mute', () => watch('sound.interrupted', { why: 'mic_muted' }))
        track.addEventListener('unmute', () => watch('mic.back'))
      }
      return stream
    } catch (error) {
      watch('mic.refused', { ms: ms(), why: (error as { name?: string } | null)?.name ?? 'unknown' })
      throw error
    }
  }
  const changed = () => {
    // How many of each, never which: a headset's name can be its owner's.
    void devices.enumerateDevices().then(
      (all) => watch('sound.devices', { inputs: all.filter((device) => device.kind === 'audioinput').length, outputs: all.filter((device) => device.kind === 'audiooutput').length, in_use: active > 0 }),
      () => undefined
    )
  }
  devices.addEventListener('devicechange', changed)
  return () => {
    devices.getUserMedia = real
    devices.removeEventListener('devicechange', changed)
  }
}

function watchContexts(): () => void {
  const Real = window.AudioContext
  if (!Real) return () => undefined
  class Watched extends Real {
    constructor(options?: AudioContextOptions) {
      super(options)
      const ms = stopwatch()
      watch('sound.opened', { rate: this.sampleRate, latency_ms: Math.round(this.baseLatency * 1000) })
      this.addEventListener('statechange', () => {
        const state = this.state as string
        watch('sound.state', { state, ms: ms(), output_ms: Math.round((this.outputLatency || 0) * 1000) })
        if (state !== 'running' && state !== 'closed' && active > 0) watch('sound.interrupted', { why: state })
      })
    }
  }
  window.AudioContext = Watched
  return () => {
    if (window.AudioContext === Watched) window.AudioContext = Real
  }
}

/** How long the Bot's voice was silent when its next piece came too late; `null` when it wasn't. A long gap is a new reply. */
export function underrunMs(queuedUntil: number, now: number): number | null {
  const gap = now - queuedUntil
  return queuedUntil > 0 && gap > 0.005 && gap < 2 ? Math.round(gap * 1000) : null
}

function watchPlayer(): () => void {
  const prototype = CallPlayer.prototype
  const play = prototype.playPCM16
  prototype.playPCM16 = function (this: CallPlayer, pcm, sampleRate) {
    const { next, context } = this as unknown as { next: number; context: AudioContext }
    const gap = underrunMs(next, context.currentTime)
    if (gap !== null) watch('sound.underrun', { ms: gap })
    return play.call(this, pcm, sampleRate)
  }
  return () => {
    prototype.playPCM16 = play
  }
}

/** Watches until the returned function is called. */
export function watchVoice(): () => void {
  const stops = [
    watchMicrophone(),
    watchContexts(),
    watchPlayer(),
    beforeStart(GatewayCall, (call) => watchPhases(call, 'gateway')),
    beforeStart(LiveCall, (call) => watchPhases(call, 'gpt_live')),
    beforeStart(OnDeviceCall, (call) => watchPhases(call, 'on_device')),
    beforeStart(DemoCall, (call) => watchPhases(call, 'demo')),
    beforeStart(Dictation, watchDictation)
  ]
  return () => stops.forEach((stop) => stop())
}
