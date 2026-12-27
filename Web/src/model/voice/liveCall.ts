/**
 * Port of UsualUI/Call/LiveCall.swift.
 *
 * A call through GPT-Live, OpenAI's full-duplex voice model, which hands real work to Hermes: it
 * listens and talks at once (speak over it to cut in), and when you ask for something it delegates;
 * the delegation becomes an ordinary turn in this chat and Hermes's reply is what it says. The
 * browser runs the WebRTC itself (`LiveMedia`); the gateway opens the session with its own OpenAI key,
 * ChatGPT sign-in or Nous account, so this page never sees it.
 */
import { describeError } from '@/gateway/errors'
import { Observable } from '@/model/observable'
import { callLevelCount, callLine, currentTool, replyText, type CallEngine, type CallLine, type CallPhase, type CallThread } from '@/model/voice/callThread'
import { LiveMedia, type LiveMessage } from '@/model/voice/liveMedia'
import { microphoneProblem, microphoneStopped, microphoneUnavailable } from '@/model/voice/microphone'
import { SpokenReply } from '@/model/voice/spokenReply'
import type { VoiceLiveService } from '@/model/voice/voiceLive'
import { watch } from '@/model/watch/watch'

export { appendChunks, delegationText } from '@/model/voice/liveMedia'

/** What the call needs of its media; a fake in tests. */
export type LiveMediaPort = Pick<LiveMedia, 'offer' | 'answer' | 'setMuted' | 'speak' | 'think' | 'close' | 'finalized'>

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

  private readonly media: LiveMediaPort
  private speaking = false
  /** The delegation Hermes is answering. */
  private delegation: Delegation | null = null
  private watching: ReturnType<typeof setInterval> | null = null
  /** The gateway session to end at hang-up (Nous credits), until it's asked for once. */
  private releaseId: string | null = null
  /** How many of each event came, for the diagnostics. */
  private readonly eventCounts = new Map<string, number>()

  constructor(
    readonly thread: CallThread,
    private readonly profile: string,
    private readonly service: VoiceLiveService,
    makeMedia: (post: (message: LiveMessage) => void) => LiveMediaPort = (post) => new LiveMedia(post)
  ) {
    super()
    this.media = makeMedia((message) => this.received(message))
  }

  get muted() {
    return this.isMuted
  }

  set muted(muted: boolean) {
    this.isMuted = muted
    this.media.setMuted(muted)
    this.changed()
  }

  async start() {
    if (this.phase.kind !== 'starting') return
    const unavailable = microphoneUnavailable()
    if (unavailable) return this.setPhase({ kind: 'failed', message: unavailable })
    if (typeof RTCPeerConnection === 'undefined') return this.setPhase({ kind: 'failed', message: 'This browser can’t make GPT-Live calls. Choose Gateway in call settings.' })
    let offer: string
    try {
      offer = await this.media.offer()
    } catch (error) {
      const name = (error as { name?: string })?.name
      return this.fail(name && name !== 'Error' ? microphoneProblem(error) : `The call couldn’t start: ${describeError(error)}`)
    }
    if (this.isOver) return
    await this.exchange(offer)
  }

  /** The page's media never talks to the gateway: the call asks it for the session, with the chat so far. */
  private async exchange(offer: string) {
    try {
      // The model and voice the gateway will use, for the diagnostics only: the answer doesn't say.
      const status = this.service.status(this.profile).catch(() => null)
      const answer = await this.service.open(offer, this.thread.history(), this.profile)
      this.releaseId = answer.releaseId
      const described = await status
      watch('live.session', { protocol: identifier(answer.protocol ?? 'live'), model: identifier(described?.model), voice: identifier(described?.voice) })
      // Hung up while the gateway opened it: a session on Nous credits is still ended.
      if (this.isOver) return this.release()
      await this.media.answer(answer.sdp, answer.protocol, answer.greeting)
    } catch (error) {
      this.fail(`GPT-Live couldn’t start: ${describeError(error)}`)
    }
  }

  end() {
    // Always tell the media to close: a start that finished after the first hang-up can still open it.
    this.media.close()
    if (this.phase.kind === 'ended') return
    if (this.phase.kind !== 'failed') this.setPhase({ kind: 'ended' })
    this.stopWatching()
    this.release()
  }

  private get isOver() {
    return this.phase.kind === 'ended' || this.phase.kind === 'failed'
  }

  // MARK: From the media

  received(message: LiveMessage) {
    switch (message.type) {
      case 'started':
        if (this.phase.kind === 'starting') this.setPhase({ kind: 'listening' })
        return
      case 'level':
        return this.heardLevel(message.mic, message.speaking)
      case 'transcript':
        return this.addTranscript(message.fromYou, message.text)
      case 'delegation':
        void this.delegate(message.id, message.prompt, message.context)
        return
      case 'error':
        watch('live.error', { code: identifier(message.code), kind: identifier(message.kind), rejected: identifier(message.rejected), fatal: message.fatal })
        // Fatal only for a sign-in or limit error before words: after that the call carries on.
        if (message.fatal) this.fail(liveErrorText(message.ends, message.message))
        return
      case 'event': {
        const name = identifier(message.name)
        const count = (this.eventCounts.get(name) ?? 0) + 1
        this.eventCounts.set(name, count)
        // Only the first of each is its own line; the rest are counted on `live.stats`.
        if (count === 1) watch('live.event', { type: name })
        return
      }
      case 'state':
        watch('live.state', { connection: identifier(message.connection), ice: identifier(message.ice) })
        return
      case 'stats':
        watch('live.stats', { ...message.sample, events: [...this.eventCounts].sort(([left], [right]) => (left < right ? -1 : 1)).map(([name, count]) => `${name}:${count}`).join('/') || null })
        return
      case 'silent':
        watch('live.silent', { protocol: identifier(message.protocol) })
        return this.fail('GPT-Live connected but isn’t answering. Choose another engine in call settings, or call again.')
      case 'unsupported':
        watch('live.unsupported', { protocol: identifier(message.protocol) })
        return this.fail('This Hermes uses a voice protocol Usual Bot doesn’t know. Update Usual Bot, or choose another engine in call settings.')
      case 'micstopped':
        return this.fail(microphoneStopped)
      case 'closed':
        this.stopWatching()
        this.release()
        if (!this.isOver && message.reason !== 'close_requested') this.setPhase({ kind: 'failed', message: `The call ended (${message.reason.replace(/_/g, ' ')}).` })
    }
  }

  private addTranscript(fromYou: boolean, text: string) {
    if (!text) return
    const last = this.transcript[this.transcript.length - 1]
    if (last && last.fromYou === fromYou) this.transcript = [...this.transcript.slice(0, -1), { ...last, text: last.text + text }]
    else this.transcript = [...this.transcript, callLine(fromYou, text.trim())]
    this.changed()
  }

  private heardLevel(mic: number, speaking: boolean) {
    this.speaking = speaking
    this.levels = [...this.levels.slice(1), this.isMuted || speaking ? 0 : mic]
    if (this.phase.kind === 'listening' && speaking) this.phase = { kind: 'speaking' }
    else if (this.phase.kind === 'speaking' && !speaking) this.phase = this.delegation ? { kind: 'thinking' } : { kind: 'listening' }
    this.changed()
  }

  /** The call can't go on: says why, ends it, and leaves the engine choice to the person. */
  private fail(message: string) {
    if (this.isOver) return
    this.setPhase({ kind: 'failed', message })
    this.stopWatching()
    this.media.close()
    this.release()
  }

  private release() {
    const id = this.releaseId
    if (!id) return
    this.releaseId = null
    void this.service.release(id, this.profile)
  }

  // MARK: Delegations

  /** GPT-Live wants Hermes: your last words become a turn in this chat, and the reply is fed back for the voice to say as it streams. */
  private async delegate(id: string, prompt: string, context: string) {
    this.stopWatching()
    this.setPhase(this.speaking ? { kind: 'speaking' } : { kind: 'thinking' })
    await this.thread.delegate(prompt, context)
    if (this.isOver) return
    // Your words are the last item now; the reply follows them.
    this.delegation = { id, replyStart: this.thread.items.length, reader: new SpokenReply(), said: false, tool: null }
    this.watching = setInterval(() => {
      if (!this.feedReply()) this.stopWatching()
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
      this.media.think(current.id, `Hermes is working: ${tool}. Not done yet.`)
    }
    // Whole sentences while it streams, the rest when the turn ends; code and file lines stay unsaid.
    const sentences = current.reader.sentences(replyText(this.thread, current.replyStart), !running)
    if (sentences.length) {
      current.said = true
      this.media.speak(current.id, sentences.join(' '))
    }
    if (running) return true
    if (!current.said) this.media.think(current.id, 'Hermes finished that request without a spoken result.')
    this.delegation = null
    if (this.phase.kind === 'thinking') this.setPhase({ kind: 'listening' })
    return false
  }

  private stopWatching() {
    if (this.watching) clearInterval(this.watching)
    this.watching = null
  }

  private setPhase(phase: CallPhase) {
    this.phase = phase
    this.changed()
  }
}

/** What a call says when a sign-in or limit error ends it before words. */
export function liveErrorText(ends: string, reason: string): string {
  return ends === 'limit'
    ? `GPT-Live’s limit is reached (${reason}). Try again later, or choose another engine in call settings.`
    : `GPT-Live couldn’t sign in (${reason}). Sign in again, or choose another engine in call settings.`
}

/** A vendor's code or event type for the diagnostics: an identifier, never words. */
export function identifier(value: unknown): string {
  const kept = (typeof value === 'string' ? value : '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 48)
  return kept || 'none'
}
