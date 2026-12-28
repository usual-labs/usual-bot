/**
 * Port of UsualUI/Call/CallSession.swift.
 *
 * One call to you, whatever engine it's on: which engine runs (`begin`), switching it (the settings,
 * Use Gateway), what it says to a screen reader, a card it waits on, its clock, and its end. The tray on
 * the message box draws one.
 */
import { Observable } from '@/model/observable'
import { CallClock } from '@/model/voice/callClock'
import { resolveCallEngine, voicePreferences, type CallEngine as EngineChoice, type CallEngineChoice } from '@/model/voice/callSettings'
import type { CallEngine, CallPhase, CallThread } from '@/model/voice/callThread'
import { used } from '@/model/watch/used'
import { watch } from '@/model/watch/watch'
import type { VoiceLiveStatus } from '@/model/voice/voiceLive'

export type CallEngineName = 'onDevice' | 'gateway' | 'gptLive' | 'demo'

/** Nobody speaking this long ends the call. */
export const silenceLimitMs = 5 * 60_000
/** Shown in the chat when the call ends itself. */
export const endedForSilence = 'The call ended after 5 minutes of silence.'

export interface CallSessionOptions {
  thread: CallThread
  /** The engine for a choice; `null` when it can't be made. */
  engine: (choice: 'onDevice' | 'gateway' | 'gptLive') => CallEngine
  /** This device can hear and speak by itself (the phone): `engine` makes `onDevice` too. */
  hasOwn?: boolean
  /** Whether GPT-Live can run; `null` when the gateway didn't answer. */
  liveStatus: () => Promise<VoiceLiveStatus | null>
  choice?: () => CallEngineChoice
  /** Why no call can start here at all: no microphone, or offline. */
  unavailable?: () => string | null
  /** An engine as it is, with nothing chosen: the demo's. */
  fixed?: CallEngine
  now?: () => number
  /** The call came up on screen and went: reading aloud stops meanwhile. */
  began?: () => void
  ended?: () => void
}

/** What's happening in the call, for the silence count: words, the engine, a reply. */
interface QuietMark {
  heard: string
  said: string
  phase: CallPhase['kind']
  running: boolean
}

export class CallSession extends Observable {
  call: CallEngine | null = null
  engine: CallEngineName | null = null
  /** Whether GPT-Live can run for this Bot; `null` until the gateway answers. */
  liveStatus: VoiceLiveStatus | null = null
  /** Set when the chosen engine can't run, e.g. GPT-Live without a sign-in on the gateway. */
  engineProblem: string | null = null
  /** The chosen engine can't run: the settings should open, to choose another. */
  wantsSettings = false
  readonly clock = new CallClock()
  /** You left the gateway's speech for this device's in this call: a failure offers the way back. */
  cameFromGateway = false
  /** Hung up: nothing starts after this, whatever was still waiting on the gateway. */
  isOver = false
  /** Raised by every engine change and by hanging up: whatever comes back from a wait to find it raised ends the engine it made. */
  private generation = 0
  /** The cards already in the chat when this call's words went: only a new one is waiting on this call. */
  private cardsBefore: Set<string> | null = null
  private phase: CallPhase['kind'] | null = null
  private quietSince: number | null = null
  private quietMark: QuietMark | null = null
  private idleWatch: ReturnType<typeof setInterval> | null = null
  private endedForQuiet = false
  private stopEngine: (() => void) | null = null
  private readonly now: () => number

  constructor(private readonly options: CallSessionOptions) {
    super()
    this.now = options.now ?? Date.now
    options.began?.()
  }

  get thread() {
    return this.options.thread
  }

  get hasOwn() {
    return this.options.hasOwn === true
  }

  /** Picks the engine (`resolveCallEngine`) and starts the call. */
  async begin() {
    const mine = this.generation
    if (this.options.fixed) return this.startCall(this.options.fixed, 'demo', mine)
    const unavailable = this.options.unavailable?.() ?? null
    if (unavailable !== null) return this.cannot(unavailable, false)
    const choice = (this.options.choice ?? (() => voicePreferences.engine))()
    if (choice === '' || choice === 'gpt-live') this.liveStatus = await this.options.liveStatus().catch(() => null)
    // Hung up or switched while the gateway answered: what came later stands.
    if (this.generation !== mine) return
    const resolved: EngineChoice = resolveCallEngine(choice, this.liveStatus, this.hasOwn)
    if (resolved.kind === 'unavailable') return this.cannot(resolved.problem, true)
    await this.startCall(this.options.engine(resolved.kind), resolved.kind, mine)
  }

  private cannot(problem: string, wantsSettings: boolean) {
    this.engineProblem = problem
    this.wantsSettings = wantsSettings
    this.changed()
  }

  /** Starts the engine unless something changed since `mine`, and ends it again if something did while it started. */
  private async startCall(engine: CallEngine, name: CallEngineName, mine: number) {
    if (this.generation !== mine || this.isOver) return engine.end()
    this.call = engine
    this.engine = name
    this.stopEngine = engine.subscribe(() => this.engineChanged())
    watch('call.began', { engine: name === 'gptLive' ? 'gpt_live' : name === 'onDevice' ? 'on_device' : name })
    used('call')
    this.changed()
    await engine.start()
    if (this.generation !== mine) return engine.end()
    this.startIdleWatch()
    this.engineChanged()
  }

  /** Ends the engine on now; what was still on its way to start gives up. */
  private dropEngine() {
    this.generation++
    this.stopEngine?.()
    this.stopEngine = null
    this.call?.end()
    this.call = null
    this.engine = null
    this.engineProblem = null
    this.wantsSettings = false
    this.phase = null
  }

  /** The engine setting changed, or you try again: end this one and start another. The clock goes on: it's still one call to you. */
  async restart() {
    if (this.isOver) return
    this.dropEngine()
    this.cameFromGateway = false
    this.changed()
    await this.begin()
  }

  /** Go on with the Bot's own speech on Hermes, leaving the setting as it is. */
  useGateway() {
    return this.goOn('gateway')
  }

  /** Go on with this device's own speech, leaving the setting as it is. */
  useOnDevice() {
    return this.goOn('onDevice')
  }

  private async goOn(name: 'onDevice' | 'gateway') {
    if (this.isOver || this.options.fixed) return
    const cameFromGateway = name === 'onDevice' && this.engine === 'gateway'
    this.dropEngine()
    this.cameFromGateway = cameFromGateway
    this.changed()
    await this.startCall(this.options.engine(name), name, this.generation)
  }

  private engineChanged() {
    const kind = this.call?.phase.kind
    if (kind && kind !== this.phase) {
      this.phase = kind
      this.cardsBefore = kind === 'thinking' ? new Set(this.thread.cards ?? []) : null
      this.clock.take(kind, this.now())
      this.checkIdle()
    }
    this.changed()
  }

  /** Ends the call, once; how long it was up, or `null` if it never came up or was already over. */
  hangUp(): number | null {
    if (this.isOver) return null
    this.isOver = true
    this.generation++
    if (this.idleWatch) clearInterval(this.idleWatch)
    this.idleWatch = null
    this.stopEngine?.()
    this.stopEngine = null
    this.call?.end()
    this.clock.take('ended', this.now())
    return this.clock.seconds(this.now())
  }

  /**
   * Hangs up and, if the call came up, leaves its line in the call's own chat, whichever chat is on
   * screen now. The one place a call ends.
   */
  finish() {
    if (this.isOver) return
    watch('call.ended', { reason: this.endedForQuiet ? 'silence' : this.problem !== null ? 'failed' : 'ended_by_person' })
    const seconds = this.hangUp()
    this.options.ended?.()
    if (seconds !== null) this.thread.addVoiceCall?.(seconds)
    this.changed()
  }

  // MARK: Silence

  /** Ends the call if 5 minutes have passed with nobody speaking: no words from you, the Bot not speaking, and no reply being worked on or played. */
  checkIdle() {
    const call = this.call
    if (this.isOver || !call) return
    const kind = call.phase.kind
    if (kind !== 'listening' && kind !== 'thinking' && kind !== 'speaking') return
    const now = this.now()
    const mark: QuietMark = {
      heard: call.heard.trim(),
      said: call.transcript.filter((line) => line.fromYou).map((line) => line.text).join(''),
      phase: kind,
      running: this.thread.isRunning
    }
    const last = this.quietMark
    const isNew = !last || last.heard !== mark.heard || last.said !== mark.said || last.phase !== mark.phase || last.running !== mark.running
    // Sound with no words is not this: a TV in the room must not keep a call alive.
    const isBusy = mark.heard !== '' || mark.running || kind !== 'listening'
    if (isNew || isBusy || this.quietSince === null) {
      this.quietMark = mark
      this.quietSince = now
      return
    }
    if (now - this.quietSince < silenceLimitMs) return
    this.endedForQuiet = true
    this.finish()
    this.thread.addNotice?.(endedForSilence)
  }

  private startIdleWatch() {
    if (this.isOver) return
    this.idleWatch ??= setInterval(() => this.checkIdle(), 1_000)
  }

  // MARK: What it says

  /** What's wrong with the call, in its own words: the engine can't run, or it failed. */
  get problem(): string | null {
    if (this.engineProblem !== null) return this.engineProblem
    return this.call?.phase.kind === 'failed' ? this.call.phase.message : null
  }

  /** A card came up after this call's words went: the turn waits on it. */
  get waitsOnCard(): boolean {
    const before = this.cardsBefore
    return before !== null && (this.thread.cards ?? []).some((card) => !before.has(card))
  }

  /** For a screen reader: what the call is doing. Not drawn: the dots and buttons say it on screen. */
  status(name: string): string {
    const { call } = this
    const phase = call?.phase ?? { kind: 'starting' as const }
    if (this.isOver || phase.kind === 'ended') return 'Call ended'
    if (this.problem !== null) return this.problem
    if (phase.kind === 'starting') return 'Connecting'
    // Muted says so whatever else is going on: nothing you say is heard.
    if (call?.muted) return 'Muted'
    if (phase.kind === 'thinking') return this.waitsOnCard ? 'Needs your OK in the chat' : 'Thinking'
    if (phase.kind === 'speaking') return `${name} is speaking`
    if (call?.ear === 'hearing') return 'Hearing you'
    return call?.ear === 'missed' ? 'Didn’t catch that' : 'Listening'
  }
}
