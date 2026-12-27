/** Port of UsualUITests/CallSilenceTests, CallSessionHangUpTests and CallStateTests.swift. */
import { describe, expect, it } from 'vitest'
import { trayLine } from '@/features/voice/trayLook'
import { Observable } from '@/model/observable'
import { CallSession, endedForSilence, silenceLimitMs, type CallSessionOptions } from '@/model/voice/callSession'
import { callLine, type CallEngine, type CallLine, type CallPhase, type CallThread } from '@/model/voice/callThread'
import type { VoiceLiveStatus } from '@/model/voice/voiceLive'

class FakeEngine extends Observable implements CallEngine {
  phase: CallPhase = { kind: 'starting' }
  transcript: CallLine[] = []
  heard = ''
  levels: number[] = []
  muted = false
  ear: 'waiting' | 'hearing' | 'missed' = 'waiting'
  starts = 0
  ends = 0
  constructor(private readonly gate: Promise<void> = Promise.resolve()) {
    super()
  }
  async start() {
    this.starts++
    await this.gate
    if (this.phase.kind === 'starting') this.become('listening')
  }
  end() {
    this.ends++
    this.phase = { kind: 'ended' }
  }
  fail() {
    this.phase = { kind: 'failed', message: 'It stopped.' }
    this.changed()
  }
  become(kind: 'listening' | 'thinking' | 'speaking') {
    this.phase = { kind }
    this.changed()
  }
}

class FakeThread implements CallThread {
  canSend = true
  isRunning = false
  items = []
  draft = ''
  needsYou = false
  cards: string[] = []
  left: string[] = []
  send() {}
  stop() {}
  async delegate() {}
  history() {
    return []
  }
  addVoiceCall(seconds: number) {
    this.left.push(`call ${seconds}`)
  }
  addNotice(text: string) {
    this.left.push(text)
  }
}

const live: VoiceLiveStatus = { mode: 'gpt-live', available: true, reason: null, model: 'm', voice: 'v' }

function session(options: Partial<CallSessionOptions> = {}) {
  const thread = new FakeThread()
  const clock = { now: 0 }
  const made: Array<[string, FakeEngine]> = []
  const call = new CallSession({
    thread,
    liveStatus: async () => null,
    choice: () => 'gateway',
    engine: (kind) => {
      const engine = new FakeEngine()
      made.push([kind, engine])
      return engine
    },
    now: () => clock.now,
    ...options
  })
  return { call, thread, clock, made }
}

describe('CallSession', () => {
  it('starts the chosen engine, and says why when it can’t run', async () => {
    const gateway = session()
    await gateway.call.begin()
    expect(gateway.made.map(([kind]) => kind)).toEqual(['gateway'])
    const automatic = session({ choice: () => '', liveStatus: async () => live })
    await automatic.call.begin()
    expect(automatic.call.engine).toBe('gptLive')
    const chosen = session({ choice: () => 'gpt-live', liveStatus: async () => ({ ...live, available: false, reason: 'no OpenAI key' }) })
    await chosen.call.begin()
    expect(chosen.made).toEqual([])
    expect(chosen.call.wantsSettings).toBe(true)
    expect(chosen.call.problem).toContain('no OpenAI key')
    // Use Gateway leaves the setting as it is.
    await chosen.call.useGateway()
    expect(chosen.call.problem).toBeNull()
    expect(chosen.call.engine).toBe('gateway')
  })

  it('goes between this device’s speech and the gateway’s, and offers only the way back', async () => {
    const { call, made } = session({ choice: () => '', hasOwn: true })
    await call.begin()
    expect(call.engine).toBe('onDevice')
    const fail = () => {
      made.at(-1)![1].fail()
    }
    fail()
    expect(trayLine(call)).toMatchObject({ useGateway: false, useOnDevice: false, tryAgain: true })
    await call.useGateway()
    fail()
    expect(trayLine(call)).toMatchObject({ useGateway: false, useOnDevice: true })
    await call.useOnDevice()
    expect(call.problem).toBeNull()
    fail()
    expect(trayLine(call)).toMatchObject({ useGateway: true, useOnDevice: false })
    expect(made.map(([kind]) => kind)).toEqual(['onDevice', 'gateway', 'onDevice'])
  })

  it('starts nothing once you hung up while the gateway answered', async () => {
    let answer: (status: VoiceLiveStatus) => void = () => undefined
    const { call, made, thread } = session({ choice: () => '', liveStatus: () => new Promise((resolve) => (answer = resolve)) })
    const beginning = call.begin()
    call.finish()
    answer(live)
    await beginning
    expect(made).toEqual([])
    // It never came up, so it leaves nothing in the chat.
    expect(thread.left).toEqual([])
  })

  it('ends an engine that finishes starting after the hang-up', async () => {
    let open: () => void = () => undefined
    const engine = new FakeEngine(new Promise((resolve) => (open = resolve)))
    const { call } = session({ engine: () => engine })
    const beginning = call.begin()
    await Promise.resolve()
    call.finish()
    open()
    await beginning
    expect(engine.phase.kind).toBe('ended')
    expect(call.status('Atlas')).toBe('Call ended')
  })

  it('ends after 5 minutes of silence, with a line in the chat', async () => {
    const { call, thread, clock, made } = session()
    await call.begin()
    clock.now += silenceLimitMs - 1_000
    call.checkIdle()
    expect(call.isOver).toBe(false)
    clock.now += 1_000
    call.checkIdle()
    expect(call.isOver).toBe(true)
    expect(made[0]![1].phase.kind).toBe('ended')
    expect(thread.left).toEqual(['call 300', endedForSilence])
  })

  it('counts again from words, and from the end of a long reply', async () => {
    const { call, thread, clock, made } = session()
    await call.begin()
    const engine = made[0]![1]
    clock.now += silenceLimitMs - 1_000
    engine.heard = 'hello'
    call.checkIdle()
    engine.heard = ''
    engine.transcript = [callLine(true, 'hello')]
    engine.become('thinking')
    thread.isRunning = true
    clock.now += 7 * 60_000
    call.checkIdle()
    expect(call.isOver).toBe(false)
    thread.isRunning = false
    engine.become('listening')
    clock.now += silenceLimitMs - 1
    call.checkIdle()
    expect(call.isOver).toBe(false)
    clock.now += 1
    call.checkIdle()
    expect(call.isOver).toBe(true)
  })

  it('waits only on a card that came up in this turn', async () => {
    const { call, thread, made } = session()
    await call.begin()
    const engine = made[0]![1]
    thread.cards = ['a1']
    engine.become('thinking')
    expect(call.status('Atlas')).toBe('Thinking')
    thread.cards = ['a1', 's2']
    expect(call.status('Atlas')).toBe('Needs your OK in the chat')
    engine.become('speaking')
    expect(call.status('Atlas')).toBe('Atlas is speaking')
    engine.become('listening')
    engine.ear = 'missed'
    expect(call.status('Atlas')).toBe('Didn’t catch that')
    engine.muted = true
    expect(call.status('Atlas')).toBe('Muted')
    call.finish()
  })

  it('keeps one clock through an engine switch', async () => {
    const { call, thread, clock, made } = session()
    await call.begin()
    clock.now += 40_000
    await call.restart()
    expect(made).toHaveLength(2)
    expect(made[0]![1].phase.kind).toBe('ended')
    clock.now += 32_000
    call.finish()
    call.finish()
    expect(thread.left).toEqual(['call 72'])
  })
})
