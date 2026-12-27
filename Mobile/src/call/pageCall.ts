/**
 * Port of UsualUI/Call/LiveCall.swift: a call through GPT-Live, whose sound a hidden web page has,
 * the one today's app uses (`live-call.html`). The page never sees the gateway: this asks for the
 * session, hands over what the voice delegates, and gives it the Bot's reply to say.
 */
import { AppState } from 'react-native'
import { describeError } from '@/gateway/errors'
import { field } from '@/gateway/json'
import { Observable } from '@/model/observable'
import { callLevelCount, callLine, currentTool, replyText, type CallEngine, type CallLine, type CallPhase, type CallThread } from '@/model/voice/callThread'
import { SpokenReply } from '@/model/voice/spokenReply'
import { stopwatch, watch } from '@/model/watch/watch'
import { native as sound } from '../../modules/call-sound'
import { endedWhileLocked } from './onDeviceCall'

/** The page says it's there every 3 s; one that iOS put to sleep can't say the call is over. */
const silenceMs = 15_000
/** How long the page may take to say goodbye to the voice before it goes. */
const goodbyeMs = 16_000
const wentQuiet = 'The call stopped responding and was ended.'

interface LiveSession {
  sdp: string
  protocol: string
  greeting: string
  release: string | null
}

interface Delegation {
  id: string
  start: number
  reader: SpokenReply
  said: boolean
  tool: string | null
}

export interface LiveGateway {
  open(offer: string, history: unknown[]): Promise<LiveSession>
  release(id: string): Promise<void>
}

export class PageCall extends Observable implements CallEngine {
  phase: CallPhase = { kind: 'starting' }
  transcript: CallLine[] = []
  readonly heard = ''
  levels: number[] = new Array<number>(callLevelCount).fill(0)
  /** The page should be on screen, somewhere: iOS plays and records only for one that is. */
  needsPage = false
  /** Runs a line of code in the page; the screen that shows it sets this. */
  runInPage: ((code: string) => void) | null = null
  private isMuted = false
  private isSpeaking = false
  private delegation: Delegation | null = null
  private replyWatch: ReturnType<typeof setInterval> | null = null
  private pageWatch: ReturnType<typeof setInterval> | null = null
  private lastBeat = 0
  private release: string | null = null
  private readonly since = stopwatch()

  constructor(
    readonly thread: CallThread,
    private readonly gateway: LiveGateway
  ) {
    super()
  }

  get muted() {
    return this.isMuted
  }

  set muted(muted: boolean) {
    this.isMuted = muted
    this.run(`setMuted(${muted})`)
    this.changed()
  }

  async start() {
    if (this.phase.kind !== 'starting' || this.needsPage) return
    if (!sound || !(await sound.askMicrophone())) return this.fail('The microphone is off for Usual Bot Trial. Turn it on in Settings › Apps › Usual Bot Trial, then call again.')
    await sound.openSession().catch(() => undefined)
    if ((this.phase as CallPhase).kind !== 'starting') return
    this.needsPage = true
    this.changed()
  }

  pageLoaded() {
    watch('live.page', { ms: this.since() })
    this.run(this.phase.kind === 'starting' ? 'start()' : 'close()')
  }

  /** iOS ended the page's own process. */
  pageDied() {
    watch('problem.live_page')
    this.fail(this.awayOr(wentQuiet))
  }

  end() {
    if (this.phase.kind === 'ended') return
    if (this.phase.kind !== 'failed') this.setPhase({ kind: 'ended' })
    this.stop()
  }

  private fail(message: string) {
    if (this.phase.kind === 'failed' || this.phase.kind === 'ended') return
    this.setPhase({ kind: 'failed', message })
    this.stop()
  }

  private stop() {
    this.run('close()')
    this.stopWatches()
    this.letGo()
    void sound?.closeSession()
    setTimeout(() => {
      this.needsPage = false
      this.changed()
    }, goodbyeMs)
  }

  private stopWatches() {
    if (this.replyWatch) clearInterval(this.replyWatch)
    if (this.pageWatch) clearInterval(this.pageWatch)
    this.replyWatch = null
    this.pageWatch = null
  }

  /** A session on Nous credits runs until it's ended. */
  private letGo() {
    if (!this.release) return
    void this.gateway.release(this.release).catch(() => undefined)
    this.release = null
  }

  private awayOr(words: string) {
    return AppState.currentState === 'active' ? words : endedWhileLocked
  }

  // MARK: From the page

  received(raw: string) {
    let message: Record<string, unknown>
    try {
      message = JSON.parse(raw) as Record<string, unknown>
    } catch {
      return
    }
    const text = (key: string) => (typeof message[key] === 'string' ? (message[key] as string) : '')
    switch (message.type) {
      case 'offer':
        return void this.exchange(text('sdp'))
      case 'started':
        if (this.phase.kind === 'starting') {
          watch('live.started', { ms: this.since() })
          this.setPhase({ kind: 'listening' })
        }
        return
      case 'heartbeat':
        return this.heardPage()
      case 'level': {
        this.isSpeaking = message.speaking === true
        this.levels = [...this.levels.slice(1), this.isMuted || this.isSpeaking ? 0 : Number(message.mic ?? 0)]
        if (this.phase.kind === 'listening' && this.isSpeaking) this.phase = { kind: 'speaking' }
        else if (this.phase.kind === 'speaking' && !this.isSpeaking) this.phase = this.delegation ? { kind: 'thinking' } : { kind: 'listening' }
        return this.changed()
      }
      case 'transcript': {
        const words = text('text')
        if (words === '') return
        const fromYou = message.speaker === 'user'
        const last = this.transcript.at(-1)
        this.transcript = last?.fromYou === fromYou ? [...this.transcript.slice(0, -1), { ...last, text: last.text + words }] : [...this.transcript, callLine(fromYou, words.trim())]
        return this.changed()
      }
      case 'delegation':
        return void this.delegate(text('id'), text('prompt'), text('context'))
      case 'error':
        watch('live.error', { code: text('code'), kind: text('kind'), rejected: text('rejected'), fatal: message.fatal === true })
        if (message.fatal === true) this.fail(message.ends === 'limit' ? 'GPT-Live’s limit is reached. Try again later, or choose another engine.' : 'GPT-Live couldn’t sign in. Sign in again, or choose another engine.')
        return
      case 'state':
        return watch('live.state', { connection: text('connection'), ice: text('ice') })
      case 'stats':
        return watch('live.stats', Object.fromEntries(Object.entries(message).filter(([key, value]) => key !== 'type' && (typeof value === 'number' || key === 'codec'))) as Record<string, number>)
      case 'silent':
        return this.fail('GPT-Live connected but isn’t answering. Choose another engine, or call again.')
      case 'unsupported':
        return this.fail('This Hermes uses a voice protocol Usual Bot doesn’t know. Choose another engine.')
      case 'failed':
        return this.fail(message.name === 'NotAllowedError' ? 'The microphone is off for Usual Bot Trial. Turn it on in Settings.' : 'The call couldn’t start.')
      case 'closed':
        watch('live.closed', { reason: text('reason'), seconds: Number(message.seconds ?? 0) })
        this.needsPage = false
        if (this.phase.kind !== 'ended' && this.phase.kind !== 'failed') this.fail(this.awayOr(`The call ended (${text('reason').replace(/_/g, ' ')}).`))
        return this.changed()
      case 'micmuted':
      case 'micended':
        watch('live.microphone', { state: message.type === 'micmuted' ? 'muted' : 'ended', away: AppState.currentState !== 'active' })
        return this.fail(endedWhileLocked)
    }
  }

  private heardPage() {
    this.lastBeat = Date.now()
    this.pageWatch ??= setInterval(() => {
      if (Date.now() - this.lastBeat < silenceMs) return
      watch('problem.live_silence', { ms: Date.now() - this.lastBeat })
      this.fail(this.awayOr(wentQuiet))
    }, 3_000)
  }

  private async exchange(offer: string) {
    const ms = stopwatch()
    try {
      const session = await this.gateway.open(offer, this.thread.history())
      this.release = session.release
      watch('live.session', { ms: ms(), protocol: session.protocol || 'live' })
      if (this.phase.kind !== 'starting') return this.letGo()
      this.run(`answer(${JSON.stringify(session.sdp)}, ${JSON.stringify(session.protocol)}, ${JSON.stringify(session.greeting)})`)
    } catch (error) {
      this.fail(`GPT-Live couldn’t start: ${describeError(error)}`)
    }
  }

  // MARK: What the voice hands to Hermes

  private async delegate(id: string, prompt: string, context: string) {
    if (this.replyWatch) clearInterval(this.replyWatch)
    this.setPhase(this.isSpeaking ? { kind: 'speaking' } : { kind: 'thinking' })
    const ms = stopwatch()
    await this.thread.delegate(prompt, context)
    watch('live.delegated', { ms: ms() })
    if (this.phase.kind === 'ended' || this.phase.kind === 'failed') return
    this.delegation = { id, start: this.thread.items.length, reader: new SpokenReply(), said: false, tool: null }
    this.replyWatch = setInterval(() => {
      if (this.feedReply() || !this.replyWatch) return
      clearInterval(this.replyWatch)
      this.replyWatch = null
    }, 200)
  }

  /** The reply's new sentences for the voice to say, and what the Bot is doing meanwhile. `false` once it's over. */
  private feedReply(): boolean {
    const current = this.delegation
    if (!current) return false
    const isRunning = this.thread.isRunning
    const tell = (name: 'think' | 'speak', words: string) => this.run(`${name}(${JSON.stringify(current.id)}, ${JSON.stringify(words)})`)
    const tool = currentTool(this.thread, current.start)
    if (tool && tool !== current.tool) {
      current.tool = tool
      tell('think', `Hermes is working: ${tool}. Not done yet.`)
    }
    const sentences = current.reader.sentences(replyText(this.thread, current.start), !isRunning)
    if (sentences.length > 0) {
      current.said = true
      tell('speak', sentences.join(' '))
    }
    if (isRunning) return true
    if (!current.said) tell('think', 'Hermes finished that request without a spoken result.')
    this.delegation = null
    if (this.phase.kind === 'thinking') this.setPhase({ kind: 'listening' })
    return false
  }

  private run(code: string) {
    this.runInPage?.(`${code}; true`)
  }

  private setPhase(phase: CallPhase) {
    this.phase = phase
    this.changed()
  }
}

/** The gateway's answer to a call's offer, with what the shared code's own reading leaves out. */
export function liveSession(value: unknown): LiveSession {
  const text = (key: string, from: unknown = value) => {
    const found = field(from, key)
    return typeof found === 'string' ? found : ''
  }
  const sdp = text('sdp', field(value, 'transport'))
  if (sdp === '') throw new Error('The gateway’s answer couldn’t be read.')
  return { sdp, protocol: text('protocol'), greeting: text('greeting').trim(), release: text('release_id') || null }
}
