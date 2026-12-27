/**
 * Port of UsualUI/Resources/live-call.html (from the official Hermes desktop app's
 * apps/desktop/src/lib/voice-live.ts): a GPT-Live call's media and events over WebRTC. It never sees
 * the gateway or its sign-in; `LiveCall` exchanges the offer and answer, and turns each delegation into
 * a Hermes turn. Every event goes through `liveWire.ts`, in the dialect the session answer named.
 */
import { decodeServerEvent, encodeClientEvent, parseWireProtocol, type LiveEvent, type LiveProtocol } from '@/model/voice/liveWire'

const appendCharLimit = 1_400
const contextWindowMs = 5 * 60_000
const contextMaxFragments = 80
const iceGatherTimeoutMs = 10_000
const closeTimeoutMs = 15_000
/** A connected call where someone spoke but no words came back this long after is silent, not slow. */
export const silentCallMs = 12_000
/** Mic frames (100 ms each) at a speaking voice's level before you count as having spoken. */
const spokenFramesNeeded = 5
/** A speaking voice's RMS after the microphone's own gain control, about −30 dB. */
const voiceRms = 0.03
/** The Bot's voice at this peak counts as it speaking; comfort noise and a muted track sit far under. */
const botVoicePeak = 0.09
/** Half a second of it, so a click or a burst of static doesn't count. */
const botVoiceFrames = 5
/** The frameless dialect may never say `session.started`: the open channel counts this long after. */
const startFallbackMs = 2_000
/** The connection's numbers for the diagnostics: often while the call settles, then now and again. */
const statsEarlyMs = 30_000
const statsEarlyEveryMs = 2_000
const statsEveryMs = 10_000

export interface Fragment {
  speaker: 'user' | 'assistant'
  text: string
  endMs: number
}

export type LiveMessage =
  | { type: 'started' }
  | { type: 'level'; mic: number; speaking: boolean }
  | { type: 'transcript'; fromYou: boolean; text: string }
  | { type: 'delegation'; id: string; prompt: string; context: string }
  /** `ends` is set for a sign-in or limit error; `fatal` when it came before any words. */
  | { type: 'error'; code: string; kind: string; rejected: string; fatal: boolean; ends: '' | 'signin' | 'limit'; message: string }
  /** An event's name, for the diagnostics. */
  | { type: 'event'; name: string }
  | { type: 'state'; connection: string; ice: string }
  | { type: 'stats'; sample: Record<string, number | string | null | undefined> }
  | { type: 'silent'; protocol: string }
  | { type: 'unsupported'; protocol: string }
  /** The microphone stopped under the call. */
  | { type: 'micstopped' }
  | { type: 'closed'; reason: string }

export class LiveMedia {
  private peer: RTCPeerConnection | null = null
  private events: RTCDataChannel | null = null
  private microphone: MediaStream | null = null
  private audio: HTMLAudioElement | null = null
  private context: AudioContext | null = null
  private probe: ReturnType<typeof setInterval> | null = null
  private closeTimer: ReturnType<typeof setTimeout> | null = null
  private watchdog: ReturnType<typeof setTimeout> | null = null
  private startFallback: ReturnType<typeof setTimeout> | null = null
  private statsTimer: ReturnType<typeof setTimeout> | null = null
  finalized = false
  /** You hung up: nothing is heard or captured from here, whatever arrives. */
  private hangingUp = false
  private counter = 0
  private fragments: Fragment[] = []
  private wire: LiveProtocol = 'live'
  private greeting = ''
  private started = false
  /** The session has shown it's live. Until then the voice stays muted, so a call that never got going plays nothing rather than the transport's comfort noise. */
  private audible = false
  /** Words came back from the call, either side. */
  private alive = false
  private spokenFrames = 0
  /** The Bot was heard speaking, words or not. */
  private voiceHeard = false
  private voiceFrames = 0
  private spokeAt: number | null = null
  private greetedAt: number | null = null
  private answeredAt = 0
  private micMuted = false
  /** Which of our events each `event_id` was, so a rejection names it. */
  private readonly sentTypes = new Map<string, string>()

  constructor(private readonly post: (message: LiveMessage) => void) {}

  /** Opens the microphone and makes the call's offer; the gateway exchanges it for `answer`. */
  async offer(): Promise<string> {
    const peer = new RTCPeerConnection()
    this.peer = peer
    const audio = new Audio()
    audio.autoplay = true
    this.audio = audio
    peer.addEventListener('track', (event) => {
      if (this.hangingUp || this.finalized) return
      audio.muted = !this.audible
      audio.srcObject = new MediaStream([event.track])
      void audio.play().catch(() => undefined)
    })
    const state = () => this.post({ type: 'state', connection: peer.connectionState, ice: peer.iceConnectionState })
    peer.addEventListener('connectionstatechange', () => {
      state()
      if (peer.connectionState === 'failed' || peer.connectionState === 'disconnected') this.finish('connection_lost')
    })
    peer.addEventListener('iceconnectionstatechange', state)
    const microphone = await navigator.mediaDevices.getUserMedia({ audio: { autoGainControl: true, echoCancellation: true, noiseSuppression: true } })
    this.microphone = microphone
    // Hung up while the browser asked for the microphone.
    if (this.finalized || this.hangingUp) {
      microphone.getTracks().forEach((track) => track.stop())
      throw new Error('The call was hung up')
    }
    for (const track of microphone.getAudioTracks()) {
      track.enabled = !this.micMuted
      peer.addTrack(track, microphone)
      track.addEventListener('mute', () => {
        if (!this.micMuted && !this.hangingUp) this.post({ type: 'micstopped' })
      })
      track.addEventListener('ended', () => {
        if (!this.hangingUp) this.post({ type: 'micstopped' })
      })
    }
    // Before the offer, so its m-line is negotiated.
    const events = peer.createDataChannel('oai-events')
    this.events = events
    events.addEventListener('message', ({ data }) => this.handle(String(data)))
    events.addEventListener('close', () => this.finish('connection_lost'))
    events.addEventListener('open', () => this.opened())
    await peer.setLocalDescription(await peer.createOffer())
    await waitForIce(peer)
    const sdp = peer.localDescription?.sdp
    if (!sdp) throw new Error('No local SDP offer')
    this.armProbe()
    return sdp
  }

  /** The session answer: the SDP, the dialect its data channel speaks, and the line to greet with. */
  async answer(sdp: string, protocol: string | null, greeting: string) {
    const parsed = parseWireProtocol(protocol)
    if (!parsed) {
      this.post({ type: 'unsupported', protocol: String(protocol) })
      return this.finish('unsupported_protocol')
    }
    this.wire = parsed
    this.greeting = greeting.trim()
    await this.peer?.setRemoteDescription({ type: 'answer', sdp })
    this.answeredAt = Date.now()
    this.statsTimer = setTimeout(() => void this.sampleStats(), 0)
  }

  setMuted(muted: boolean) {
    this.micMuted = muted
    for (const track of this.microphone?.getAudioTracks() ?? []) track.enabled = !muted
    this.send({ type: muted ? 'session.input_audio.mute' : 'session.input_audio.unmute', event_id: this.nextId(muted ? 'mute' : 'unmute') })
  }

  /** Hermes's answer, or the greeting (no delegation), for the voice to say (paraphrased). */
  speak(delegationId: string | null, content: string) {
    for (const chunk of appendChunks(content)) this.send({ type: 'session.commentary.append', delegation_id: delegationId, content: chunk, event_id: this.nextId('say') })
  }

  /** Quiet progress for the voice ("Hermes is running the tests…"). */
  think(delegationId: string, content: string) {
    const text = content.replace(/\s+/g, ' ').trim().slice(0, appendCharLimit)
    if (text) this.send({ type: 'session.thinking.append', delegation_id: delegationId, content: text, event_id: this.nextId('think') })
  }

  /** Hang up: what you hear and what the call hears stop now; the session closes behind it. */
  close() {
    if (this.finalized || this.hangingUp) return
    this.stopMedia()
    if (!this.send({ type: 'session.close' })) return this.finish('close_requested')
    this.closeTimer = setTimeout(() => this.finish('close_requested'), closeTimeoutMs)
  }

  // MARK: Events

  private nextId(prefix: string) {
    this.counter += 1
    return `${prefix}_${this.counter}`
  }

  private send(event: LiveEvent): boolean {
    if (!this.events || this.events.readyState !== 'open') return false
    for (const frame of encodeClientEvent(this.wire, event)) {
      this.events.send(JSON.stringify(frame))
      if (typeof frame.event_id !== 'string') continue
      this.sentTypes.set(frame.event_id, String(frame.type))
      if (this.sentTypes.size > 200) this.sentTypes.delete(this.sentTypes.keys().next().value!)
    }
    return true
  }

  /** Greets on `session.started`, as Hermes does; the frameless dialect may not say it. */
  private opened() {
    if (this.wire !== 'frameless_bidi') return
    this.startFallback = setTimeout(() => {
      this.startFallback = null
      if (!this.started) this.markStarted()
    }, startFallbackMs)
  }

  private markStarted() {
    if (this.startFallback) clearTimeout(this.startFallback)
    this.startFallback = null
    if (!this.started) {
      this.started = true
      if (this.greeting && !this.hangingUp) {
        this.greetedAt = Date.now()
        this.speak(null, this.greeting)
        this.armWatchdog()
      }
    }
    this.post({ type: 'started' })
  }

  /** `session.started`, words, or a hand-off. The frameless dialect's open channel isn't enough: it opened on calls that then only hissed. */
  private confirmed() {
    if (this.audible || this.finalized || this.hangingUp) return
    this.audible = true
    if (this.audio) this.audio.muted = false
  }

  handle(raw: string) {
    let event: LiveEvent
    try {
      const frame = JSON.parse(raw) as LiveEvent
      this.post({ type: 'event', name: String(frame.type ?? '') })
      event = decodeServerEvent(frame)
    } catch {
      return
    }
    // Hung up: only the server's close still matters.
    if (this.hangingUp && event.type !== 'session.closed') return
    switch (event.type) {
      case 'session.started':
        this.confirmed()
        this.markStarted()
        return
      case 'session.input_transcript.delta':
      case 'session.output_transcript.delta':
        this.heardWords(event)
        return
      case 'session.delegation.created': {
        this.confirmed()
        const id = (event.delegation as { id?: string } | undefined)?.id
        if (id) this.post({ type: 'delegation', id, ...delegationText(this.fragments) })
        return
      }
      case 'error':
        this.failed(event)
        return
      case 'session.closed':
        this.finish(String(event.reason || 'closed'))
    }
  }

  private heardWords(event: LiveEvent) {
    const fragment: Fragment = {
      speaker: event.type === 'session.input_transcript.delta' ? 'user' : 'assistant',
      text: typeof event.delta === 'string' ? event.delta : '',
      endMs: typeof event.end_ms === 'number' ? event.end_ms : 0
    }
    if (fragment.text.trim()) {
      this.alive = true
      this.clearWatchdog()
    }
    this.confirmed()
    this.fragments.push(fragment)
    if (this.fragments.length > 2_000) this.fragments.splice(0, this.fragments.length - 1_500)
    this.post({ type: 'transcript', fromYou: fragment.speaker === 'user', text: fragment.text })
  }

  private failed(event: LiveEvent) {
    // The Live API nests the details under `error`; codex's frameless errors may carry them at the top.
    const error = (event.error ?? {}) as Record<string, unknown>
    const code = String(error.code || event.code || '')
    // Late appends after our own close.
    if (code === 'context_injection_incomplete') return
    const id = String(error.event_id || error.client_event_id || event.client_event_id || '')
    const kind = String(error.type || '')
    const ends = errorEnds(kind, code)
    this.post({
      type: 'error',
      code,
      kind,
      rejected: (id && this.sentTypes.get(id)) || '',
      // Before words, only a sign-in or limit error ends the call; anything else is noted and it goes on.
      fatal: !this.alive && ends !== '',
      ends,
      message: String(error.message || event.message || 'GPT-Live error')
    })
  }

  // MARK: The silent call

  /** One microphone frame's RMS. Counts only once the call can hear you, and not while you're muted. */
  micFrame(rms: number) {
    if (this.spokeAt !== null || this.micMuted || this.hangingUp || this.events?.readyState !== 'open') return
    if (rms >= voiceRms) this.spokenFrames += 1
    if (this.spokenFrames < spokenFramesNeeded) return
    this.spokeAt = Date.now()
    this.armWatchdog()
  }

  /** One frame of the Bot's voice. One that speaks without transcripts we can decode still answers. */
  voiceFrame(peak: number) {
    if (this.voiceHeard || !this.audible || this.hangingUp) return
    this.voiceFrames = peak > botVoicePeak ? this.voiceFrames + 1 : 0
    if (this.voiceFrames < botVoiceFrames) return
    this.voiceHeard = true
    this.clearWatchdog()
  }

  private clearWatchdog() {
    if (this.watchdog) clearTimeout(this.watchdog)
    this.watchdog = null
  }

  /** Counts from the later of your first words and the greeting. */
  private armWatchdog() {
    this.clearWatchdog()
    if (this.alive || this.voiceHeard || this.finalized || this.hangingUp) return
    const since = Math.max(this.spokeAt ?? -Infinity, this.greetedAt ?? -Infinity)
    if (since === -Infinity) return
    this.watchdog = setTimeout(() => this.post({ type: 'silent', protocol: this.wire }), Math.max(0, since + silentCallMs - Date.now()))
  }

  /** Microphone and voice loudness, 0…1, ten times a second. */
  private armProbe() {
    try {
      const context = new AudioContext()
      this.context = context
      const analyser = (stream: MediaStream) => {
        const node = context.createAnalyser()
        node.fftSize = 512
        context.createMediaStreamSource(stream).connect(node)
        return node
      }
      const mic = analyser(this.microphone!)
      let voice: AnalyserNode | null = null
      let quiet = 0
      this.probe = setInterval(() => {
        const source = this.audio?.srcObject
        if (!voice && source instanceof MediaStream) voice = analyser(source)
        const spoken = loudness(voice).peak
        const heard = loudness(mic)
        this.micFrame(heard.rms)
        this.voiceFrame(spoken)
        quiet = spoken > botVoicePeak ? 0 : quiet + 1
        this.post({ type: 'level', mic: heard.peak, speaking: quiet < 4 })
      }, 100)
    } catch {
      // No analyser: no dots, the call still works.
    }
  }

  /** The connection's numbers, no words: what arrives, how it decodes, and what the microphone sends. */
  private async sampleStats() {
    this.statsTimer = null
    if (this.finalized || typeof this.peer?.getStats !== 'function') return
    try {
      const report = await this.peer.getStats()
      const all = new Map<string, Record<string, never>>()
      report.forEach((stat) => all.set(stat.id, stat))
      const sample: Record<string, number | string | null | undefined> = { at: Date.now() - this.answeredAt }
      for (const stat of all.values()) {
        const { kind, mediaType, type } = stat as Record<string, unknown>
        if (kind !== 'audio' && mediaType !== 'audio') continue
        if (type === 'inbound-rtp') {
          const codec = all.get(stat.codecId!)
          Object.assign(sample, { codec: codec?.mimeType, received: stat.packetsReceived, lost: stat.packetsLost, jitter: stat.jitter, level: stat.audioLevel, concealed: stat.concealedSamples })
        } else if (type === 'outbound-rtp') sample.sent = stat.packetsSent
        else if (type === 'media-source') sample.mic = stat.audioLevel
      }
      if (this.audio) sample.muted = this.audio.muted ? 1 : 0
      if (!this.finalized) this.post({ type: 'stats', sample })
    } catch {
      // No numbers this time; the call goes on.
    }
    if (this.finalized) return
    this.statsTimer = setTimeout(() => void this.sampleStats(), Date.now() - this.answeredAt < statsEarlyMs ? statsEarlyEveryMs : statsEveryMs)
  }

  // MARK: The end

  /** Terminal for media; safe to repeat. */
  private stopMedia() {
    this.hangingUp = true
    this.clearWatchdog()
    if (this.startFallback) clearTimeout(this.startFallback)
    if (this.probe) clearInterval(this.probe)
    this.startFallback = null
    this.probe = null
    this.microphone?.getTracks().forEach((track) => track.stop())
    if (this.audio) {
      this.audio.muted = true
      this.audio.pause()
    }
  }

  private finish(reason: string) {
    if (this.finalized) return
    this.finalized = true
    if (this.closeTimer) clearTimeout(this.closeTimer)
    if (this.statsTimer) clearTimeout(this.statsTimer)
    this.stopMedia()
    void this.context?.close().catch(() => undefined)
    this.events?.close()
    this.peer?.close()
    if (this.audio) this.audio.srcObject = null
    this.post({ type: 'closed', reason })
  }
}

/** Peak for the dots, RMS for whether it's a voice. */
function loudness(node: AnalyserNode | null): { peak: number; rms: number } {
  if (!node) return { peak: 0, rms: 0 }
  const buffer = new Uint8Array(node.frequencyBinCount)
  node.getByteTimeDomainData(buffer)
  let peak = 0
  let energy = 0
  for (const sample of buffer) {
    const value = (sample - 128) / 128
    peak = Math.max(peak, Math.abs(value))
    energy += value * value
  }
  return { peak: Math.min(peak * 2, 1), rms: Math.sqrt(energy / buffer.length) }
}

/** OpenAI's sign-in and limit names. Anything else is noted and the call goes on. */
function errorEnds(type: string, code: string): '' | 'signin' | 'limit' {
  if (type === 'authentication_error' || code === 'invalid_api_key') return 'signin'
  const limits = ['insufficient_quota', 'rate_limit_error', 'rate_limit_exceeded', 'rate_limited']
  return limits.includes(type) || limits.includes(code) ? 'limit' : ''
}

function waitForIce(connection: RTCPeerConnection): Promise<void> {
  if (connection.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    // The vendor answers with what it has.
    const timer = setTimeout(resolve, iceGatherTimeoutMs)
    connection.addEventListener('icegatheringstatechange', () => {
      if (connection.iceGatheringState !== 'complete') return
      clearTimeout(timer)
      resolve()
    })
  })
}

/** The delegation's text is your last words; the spoken exchange around it goes as context. */
export function delegationText(fragments: readonly Fragment[]): { prompt: string; context: string } {
  const last = fragments[fragments.length - 1]
  const floor = last ? last.endMs - contextWindowMs : 0
  const recent = fragments.filter((fragment) => fragment.endMs >= floor).slice(-contextMaxFragments)
  const turns: Array<{ speaker: Fragment['speaker']; text: string }> = []
  for (const fragment of recent) {
    const previous = turns[turns.length - 1]
    if (previous && previous.speaker === fragment.speaker) previous.text += fragment.text
    else turns.push({ speaker: fragment.speaker, text: fragment.text })
  }
  const lastUser = [...turns].reverse().find((turn) => turn.speaker === 'user')
  const prompt = (lastUser?.text ?? '').replace(/\s+/g, ' ').trim()
  const spoken = turns
    .map((turn) => `${turn.speaker === 'user' ? 'User' : 'Voice assistant'}: ${turn.text.replace(/\s+/g, ' ').trim()}`)
    .filter((line) => !line.endsWith(': '))
    .join('\n')
  return { prompt: prompt || spoken.slice(-400), context: spoken }
}

/** Text cut into pieces GPT-Live takes in one append, at sentence ends where it can. */
export function appendChunks(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  if (clean.length <= appendCharLimit) return [clean]
  const out: string[] = []
  let current = ''
  for (const sentence of clean.split(/(?<=[.!?])\s+/)) {
    if (sentence.length > appendCharLimit) {
      if (current) out.push(current)
      current = ''
      for (let index = 0; index < sentence.length; index += appendCharLimit) out.push(sentence.slice(index, index + appendCharLimit))
      continue
    }
    const candidate = current ? `${current} ${sentence}` : sentence
    if (candidate.length > appendCharLimit) {
      out.push(current)
      current = sentence
    } else {
      current = candidate
    }
  }
  if (current) out.push(current)
  return out
}
