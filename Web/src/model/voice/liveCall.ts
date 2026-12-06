/**
 * Port of UsualUI/Call/LiveCall.swift and its page, UsualUI/Resources/live-call.html (itself from
 * the official Hermes desktop app's `apps/desktop/src/lib/voice-live.ts`).
 *
 * A call through GPT-Live, OpenAI's full-duplex voice model, which hands real work to Hermes: it
 * listens and talks at once (speak over it to cut in), and when you ask for something it delegates;
 * the delegation becomes an ordinary turn in this chat and Hermes's reply is what it says. The
 * browser runs the WebRTC itself; the gateway opens the session with its own OpenAI key, so this
 * page never sees it. OpenAI bills the call's minutes.
 */
import { describeError } from '@/gateway/errors'
import { Observable } from '@/model/observable'
import { callLevelCount, callLine, currentTool, replyText, type CallEngine, type CallLine, type CallPhase, type CallThread } from '@/model/voice/callThread'
import { microphoneProblem, microphoneUnavailable } from '@/model/voice/microphone'
import { SpokenReply } from '@/model/voice/spokenReply'
import type { VoiceLiveService } from '@/model/voice/voiceLive'

const appendCharLimit = 1_400
const contextWindowMs = 5 * 60_000
const contextMaxFragments = 80
const iceGatherTimeoutMs = 10_000
const closeTimeoutMs = 15_000

interface Fragment {
  speaker: 'user' | 'assistant'
  text: string
  endMs: number
}

/** A request GPT-Live handed to Hermes: where the reply starts in the chat and how much of it the voice has been given. */
interface Delegation {
  id: string
  replyStart: number
  reader: SpokenReply
  said: boolean
  tool: string | null
}

export class LiveCall extends Observable implements CallEngine {
  phase: CallPhase = { kind: 'starting' }
  transcript: CallLine[] = []
  /** GPT-Live transcribes both sides into the transcript as it goes. */
  readonly heard = ''
  levels: number[] = new Array<number>(callLevelCount).fill(0)
  private isMuted = false

  private peer: RTCPeerConnection | null = null
  private events: RTCDataChannel | null = null
  private microphone: MediaStream | null = null
  private audio: HTMLAudioElement | null = null
  private context: AudioContext | null = null
  private probe: ReturnType<typeof setInterval> | null = null
  private closeTimer: ReturnType<typeof setTimeout> | null = null
  private finalized = false
  private counter = 0
  private fragments: Fragment[] = []
  private speaking = false
  /** The delegation Hermes is answering. */
  private delegation: Delegation | null = null
  private watch: ReturnType<typeof setInterval> | null = null

  constructor(
    readonly thread: CallThread,
    private readonly profile: string,
    private readonly service: VoiceLiveService
  ) {
    super()
  }

  get muted() {
    return this.isMuted
  }

  set muted(muted: boolean) {
    this.isMuted = muted
    for (const track of this.microphone?.getAudioTracks() ?? []) track.enabled = !muted
    this.send({ type: muted ? 'session.input_audio.mute' : 'session.input_audio.unmute', event_id: this.nextId(muted ? 'mute' : 'unmute') })
    this.changed()
  }

  async start() {
    if (this.phase.kind !== 'starting') return
    const unavailable = microphoneUnavailable()
    if (unavailable) return this.setPhase({ kind: 'failed', message: unavailable })
    if (typeof RTCPeerConnection === 'undefined') return this.setPhase({ kind: 'failed', message: 'This browser can’t make GPT-Live calls. Choose Gateway in the call settings.' })
    let offer: string
    try {
      offer = await this.makeOffer()
    } catch (error) {
      const name = (error as { name?: string })?.name
      this.setPhase({ kind: 'failed', message: name ? microphoneProblem(error) : `The call couldn’t start: ${describeError(error)}` })
      return this.finish('failed')
    }
    if (this.phase.kind !== 'starting') return
    // The page, not the voice, asks the gateway for the session, with the chat so far.
    try {
      const answer = await this.service.answer(offer, this.thread.history(), this.profile)
      if (this.finalized) return
      await this.peer?.setRemoteDescription({ type: 'answer', sdp: answer })
    } catch (error) {
      this.setPhase({ kind: 'failed', message: `GPT-Live couldn’t start: ${describeError(error)}` })
      this.close()
    }
  }

  private async makeOffer(): Promise<string> {
    const peer = new RTCPeerConnection()
    this.peer = peer
    const audio = new Audio()
    audio.autoplay = true
    this.audio = audio
    peer.addEventListener('track', (event) => {
      audio.srcObject = new MediaStream([event.track])
      void audio.play().catch(() => undefined)
    })
    peer.addEventListener('connectionstatechange', () => {
      if (peer.connectionState === 'failed' || peer.connectionState === 'disconnected') this.finish('connection_lost')
    })
    this.microphone = await navigator.mediaDevices.getUserMedia({ audio: { autoGainControl: true, echoCancellation: true, noiseSuppression: true } })
    for (const track of this.microphone.getAudioTracks()) peer.addTrack(track, this.microphone)
    // Before the offer, so its m-line is negotiated.
    const events = peer.createDataChannel('oai-events')
    this.events = events
    events.addEventListener('message', ({ data }) => this.handle(String(data)))
    events.addEventListener('close', () => this.finish('connection_lost'))
    await peer.setLocalDescription(await peer.createOffer())
    await waitForIce(peer)
    const sdp = peer.localDescription?.sdp
    if (!sdp) throw new Error('No local SDP offer')
    this.armProbe()
    return sdp
  }

  end() {
    if (this.phase.kind === 'ended') return
    if (this.phase.kind !== 'failed') this.setPhase({ kind: 'ended' })
    this.stopWatch()
    this.close()
  }

  // MARK: From the voice

  private handle(raw: string) {
    let event: { type?: string; delta?: string; end_ms?: number; delegation?: { id?: string }; error?: { code?: string; message?: string }; reason?: string }
    try {
      event = JSON.parse(raw)
    } catch {
      return
    }
    switch (event.type) {
      case 'session.started':
        if (this.phase.kind === 'starting') this.setPhase({ kind: 'listening' })
        return
      case 'session.input_transcript.delta':
      case 'session.output_transcript.delta': {
        const fragment: Fragment = { speaker: event.type === 'session.input_transcript.delta' ? 'user' : 'assistant', text: event.delta ?? '', endMs: event.end_ms ?? 0 }
        this.fragments.push(fragment)
        if (this.fragments.length > 2_000) this.fragments.splice(0, this.fragments.length - 1_500)
        this.addTranscript(fragment.speaker === 'user', fragment.text)
        return
      }
      case 'session.delegation.created':
        if (event.delegation?.id) {
          const { prompt, context } = delegationText(this.fragments)
          void this.delegate(event.delegation.id, prompt, context)
        }
        return
      case 'error':
        // Late appends after our own close.
        if (event.error?.code === 'context_injection_incomplete') return
        console.warn('[usual-bot] GPT-Live:', event.error?.message ?? 'GPT-Live error')
        return
      case 'session.closed':
        this.finish(event.reason || 'closed')
    }
  }

  private addTranscript(fromYou: boolean, text: string) {
    if (!text) return
    const last = this.transcript[this.transcript.length - 1]
    if (last && last.fromYou === fromYou) this.transcript = [...this.transcript.slice(0, -1), { ...last, text: last.text + text }]
    else this.transcript = [...this.transcript, callLine(fromYou, text.trim())]
    this.changed()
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
      const level = (node: AnalyserNode | null) => {
        if (!node) return 0
        const buffer = new Uint8Array(node.frequencyBinCount)
        node.getByteTimeDomainData(buffer)
        let peak = 0
        for (const sample of buffer) peak = Math.max(peak, Math.abs(sample - 128))
        return Math.min(peak / 64, 1)
      }
      let quiet = 0
      this.probe = setInterval(() => {
        const source = this.audio?.srcObject
        if (!voice && source instanceof MediaStream) voice = analyser(source)
        quiet = level(voice) > 0.09 ? 0 : quiet + 1
        this.heardLevel(level(mic), quiet < 4)
      }, 100)
    } catch {
      // No analyser: no dots, the call still works.
    }
  }

  private heardLevel(mic: number, speaking: boolean) {
    this.speaking = speaking
    this.levels = [...this.levels.slice(1), this.isMuted || speaking ? 0 : mic]
    if (this.phase.kind === 'listening' && speaking) this.phase = { kind: 'speaking' }
    else if (this.phase.kind === 'speaking' && !speaking) this.phase = this.delegation ? { kind: 'thinking' } : { kind: 'listening' }
    this.changed()
  }

  // MARK: Delegations

  /** GPT-Live wants Hermes: your last words become a turn in this chat, and the reply is fed back for the voice to say as it streams. */
  private async delegate(id: string, prompt: string, context: string) {
    this.stopWatch()
    this.setPhase(this.speaking ? { kind: 'speaking' } : { kind: 'thinking' })
    await this.thread.delegate(prompt, context)
    if (this.finalized) return
    // Your words are the last item now; the reply follows them.
    this.delegation = { id, replyStart: this.thread.items.length, reader: new SpokenReply(), said: false, tool: null }
    this.watch = setInterval(() => {
      if (!this.feedReply()) this.stopWatch()
    }, 200)
  }

  /** One look at the reply: says its new sentences, and tool progress meanwhile. `false` once the turn is over. */
  private feedReply(): boolean {
    const current = this.delegation
    if (!current) return false
    const running = this.thread.isRunning
    const tool = currentTool(this.thread, current.replyStart)
    if (tool && tool !== current.tool) {
      current.tool = tool
      this.think(current.id, `Hermes is working: ${tool}. Not done yet.`)
    }
    // Whole sentences while it streams, the rest when the turn ends; code and file lines stay unsaid.
    const sentences = current.reader.sentences(replyText(this.thread, current.replyStart), !running)
    if (sentences.length) {
      current.said = true
      this.speak(current.id, sentences.join(' '))
    }
    if (running) return true
    if (!current.said) this.think(current.id, 'Hermes finished that request without a spoken result.')
    this.delegation = null
    if (this.phase.kind === 'thinking') this.setPhase({ kind: 'listening' })
    return false
  }

  private stopWatch() {
    if (this.watch) clearInterval(this.watch)
    this.watch = null
  }

  // MARK: To the voice

  private nextId(prefix: string) {
    this.counter += 1
    return `${prefix}_${this.counter}`
  }

  private send(event: Record<string, unknown>): boolean {
    if (!this.events || this.events.readyState !== 'open') return false
    this.events.send(JSON.stringify(event))
    return true
  }

  /** Hermes's answer, for the voice to say (paraphrased). */
  private speak(delegationId: string, content: string) {
    for (const chunk of appendChunks(content)) this.send({ type: 'session.commentary.append', delegation_id: delegationId, content: chunk, event_id: this.nextId('say') })
  }

  /** Quiet progress for the voice ("Hermes is running the tests…"). */
  private think(delegationId: string, content: string) {
    const text = content.replace(/\s+/g, ' ').trim().slice(0, appendCharLimit)
    if (text) this.send({ type: 'session.thinking.append', delegation_id: delegationId, content: text, event_id: this.nextId('think') })
  }

  private close() {
    if (this.finalized) return
    if (!this.send({ type: 'session.close' })) return this.finish('close_requested')
    this.closeTimer = setTimeout(() => this.finish('close_requested'), closeTimeoutMs)
  }

  private finish(reason: string) {
    if (this.finalized) return
    this.finalized = true
    if (this.closeTimer) clearTimeout(this.closeTimer)
    if (this.probe) clearInterval(this.probe)
    this.stopWatch()
    void this.context?.close().catch(() => undefined)
    this.microphone?.getTracks().forEach((track) => track.stop())
    this.events?.close()
    this.peer?.close()
    if (this.audio) {
      this.audio.srcObject = null
      this.audio.pause()
    }
    if (this.phase.kind !== 'ended' && this.phase.kind !== 'failed' && reason !== 'close_requested') this.setPhase({ kind: 'failed', message: `The call ended (${reason.replace(/_/g, ' ')}).` })
  }

  private setPhase(phase: CallPhase) {
    this.phase = phase
    this.changed()
  }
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
