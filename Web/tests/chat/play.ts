/**
 * Plays a recording through a chat, as QueueTests.swift's and GoalTests.swift's `play`: each
 * recorded request is a step the test takes, answered as the gateway answered it, with the events in
 * between in the order they came. The app's own submission IDs take the recorded ones' place in what
 * the gateway sends back.
 */
import { expect } from 'vitest'
import type { CachedThread } from '@/model/chat/cachedThread'
import type { ChatThread } from '@/model/chat/ChatThread'
import { chatOn, type Frame, Recording, ScriptedGateway, until } from './gateway'

export interface Step {
  method: string
  /** Waited for before `act`. */
  ready?: () => boolean
  act?: () => void
  /** Params the app must send as recorded. */
  same?: string[]
}

export const readyFrame: Frame = { jsonrpc: '2.0', method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true, replay_epoch: 'e1' } } }

/** A chat open on `local-chat`, attached with `resume`. */
export async function openChat(resume: unknown, setUp: (gateway: ScriptedGateway) => void = () => {}, cached?: CachedThread) {
  const gateway = new ScriptedGateway()
  setUp(gateway)
  await gateway.connect(readyFrame)
  const { thread, heard } = chatOn(gateway, 'scout', {}, cached)
  thread.open('local-chat')
  await gateway.answer(0, 'session.resume', resume)
  await until(() => thread.isAttached, 'the chat to attach')
  return { gateway, thread, heard }
}

export interface Played {
  thread: ChatThread
  gateway: ScriptedGateway
  /** Hook for each event frame before it's delivered. */
}

export async function play(
  name: string,
  steps: (thread: ChatThread) => Step[],
  options: { start?: (recording: Recording) => number; setUp?: (gateway: ScriptedGateway) => void; beforeEvent?: (frame: Frame, thread: ChatThread) => Promise<void> } = {}
): Promise<Played> {
  const recording = new Recording(name)
  const { thread, gateway } = await openChat(recording.result('session.resume'), options.setUp)
  const swaps = new Map<string, string>()
  const requestIds = new Map<unknown, unknown>()
  let delivered = 0
  // `session.resume` was the first.
  let answered = 1
  const queue = steps(thread)
  const start = options.start?.(recording) ?? recording.entries.findIndex((entry) => entry.frame.result?.display_messages !== undefined)
  for (const entry of recording.entries.slice(start + 1)) {
    if (entry.dir === 'out') {
      const step = queue.shift()
      if (!step) throw new Error(`The recording has a request the test doesn't make: ${entry.frame.method}`)
      // The gateway sent these before it got the request, so the app has seen them by then.
      const seen = delivered
      await until(() => thread.lastSeq >= seen, `events up to ${seen}`)
      await until(step.ready ?? (() => true), `ready for ${step.method}`)
      // Counted in order: one the app sends by itself may already be out.
      const sent = answered
      answered += 1
      step.act?.()
      await until(() => gateway.sent.length > sent, `${step.method} to be sent`)
      const request = gateway.sent[sent]
      expect(request.method).toBe(step.method)
      expect(entry.frame.method).toBe(step.method)
      expect(request.params?.profile).toBe('scout')
      for (const key of step.same ?? []) expect(request.params?.[key], `${step.method} ${key}`).toEqual(entry.frame.params?.[key])
      requestIds.set(entry.frame.id, request.id)
      const recorded = entry.frame.params?.submission_id
      if (typeof recorded === 'string') swaps.set(recorded, request.params.submission_id)
      continue
    }
    let frame = entry.frame
    if (frame.id !== undefined) frame = { ...frame, id: requestIds.get(frame.id) }
    let text = JSON.stringify(frame)
    for (const [recorded, own] of swaps) text = text.split(recorded).join(own)
    const parsed = JSON.parse(text) as Frame
    await options.beforeEvent?.(parsed, thread)
    // A queued message taken back ends no turn, so the chat never hears of it.
    const payload = parsed.params?.payload
    if (payload?.outcome !== 'cancelled' || payload?.status !== undefined) delivered = Math.max(delivered, parsed.params?.seq ?? 0)
    gateway.deliver(parsed)
  }
  expect(queue).toEqual([])
  return { thread, gateway }
}
