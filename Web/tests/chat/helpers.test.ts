/** HelperTests.swift's cases: what each helper shows, the list a chat reads when it attaches, and Stop and Steer. */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { afterEach, describe, expect, it } from 'vitest'
import type { Helper } from '@/model/chat/liveActivity'
import { ThreadState } from '@/model/chat/threadState'
import type { ScriptedGateway } from './gateway'
import { until } from './gateway'
import { openChat } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

const event = (type: string, payload: Record<string, unknown> = {}) => ({ type, session_id: 'local-chat', payload }) as unknown as GatewayEvent

function running() {
  const state = new ThreadState()
  state.sendLocally('go')
  return state
}

const keptHelpers = (state: ThreadState): Helper[][] => state.items.flatMap((item) => (item.content.kind === 'progress' ? [item.content.helpers] : []))

const snapshot = { session_id: 'local-chat', running: false, execution_generation: 3, revision: 5, subscription_id: 'sub-1', replay_epoch: 'e1', last_sequence: 0, display_messages: [] }

async function open(helpers: unknown[] | null) {
  const opened = await openChat(snapshot, (gateway) => {
    gateway.helpers = helpers
  })
  gateways.push(opened.gateway)
  return opened
}

describe('helpers', () => {
  it('keep their model, time and how they ended', () => {
    const state = running()
    state.apply(event('subagent.start', { subagent_id: 'a', goal: 'Read', model: 'claude-haiku-5-5' }))
    state.apply(event('subagent.start', { subagent_id: 'b', goal: 'Write' }))
    expect(state.live.helpers[0].model).toBe('claude-haiku-5-5')
    expect(state.live.helpers[0].subagentId).toBe('a')
    expect(state.live.helpers.every((helper) => helper.startedAt !== undefined)).toBe(true)
    state.apply(event('subagent.complete', { subagent_id: 'a', status: 'completed', duration_seconds: 42 }))
    state.apply(event('subagent.complete', { subagent_id: 'b', status: 'interrupted' }))
    expect(state.live.helpers.map((helper) => helper.status)).toEqual(['done', 'stopped'])
    expect(state.live.helpers[0].seconds).toBe(42)
    // The finished turn keeps them, with their time, in its fold.
    state.apply(event('message.complete', { text: 'Done', status: 'complete' }))
    const kept = keptHelpers(state)[0]
    expect(kept[0].seconds).toBe(42)
    expect(kept[1].status).toBe('stopped')
    expect(kept[1].seconds).toBeDefined()
  })

  it('can’t be controlled without an ID', () => {
    const state = running()
    state.apply(event('subagent.start', { task_index: 0, goal: 'One' }))
    expect(state.live.helpers[0].subagentId).toBeUndefined()
  })

  it('come back from the list when they were already running', () => {
    const state = running()
    const asked = Date.now()
    state.live.adoptHelpers(
      [
        { subagent_id: 'a', goal: 'Read', status: 'running', model: 'm', started_at: (asked - 90_000) / 1000, last_tool: 'read_file', accepting_steer: false },
        { subagent_id: 'b', goal: 'Done already', status: 'completed' }
      ],
      asked
    )
    expect(state.live.helpers.map((helper) => helper.id)).toEqual(['a'])
    const helper = state.live.helpers[0]
    expect(helper.model).toBe('m')
    expect(helper.tool).toBe('read_file')
    expect(helper.acceptsSteer).toBe(false)
    expect(Math.abs((helper.startedAt ?? 0) - (asked - 90_000))).toBeLessThan(1000)
  })

  it('leave the list when they ended unseen, but not when they’re newer than it', () => {
    const state = running()
    state.apply(event('subagent.start', { subagent_id: 'old', goal: 'Old' }))
    state.live.adoptHelpers([], Date.now() + 60_000)
    expect(state.live.helpers).toEqual([])
    state.apply(event('subagent.start', { subagent_id: 'new', goal: 'New' }))
    state.live.adoptHelpers([], Date.now() - 1000)
    expect(state.live.helpers.map((helper) => helper.id)).toEqual(['new'])
  })

  it('are read when the chat attaches, and Stop goes to the one helper', async () => {
    const { thread, gateway } = await open([{ subagent_id: 'sa-1', goal: 'Read the logs', status: 'running' }])
    await until(() => thread.state.live.helpers.length === 1, 'the helper')
    expect(thread.controlsHelpers).toBe(true)
    expect(thread.sidebar.helperRunning).toBe(true)

    thread.stopHelper('sa-1')
    expect(thread.busyHelpers.has('sa-1')).toBe(true)
    const stop = await gateway.answer(1, 'subagent.interrupt', { found: true, subagent_id: 'sa-1' })
    expect(stop).toEqual({ session_id: 'local-chat', subagent_id: 'sa-1', profile: 'scout' })
    await until(() => thread.busyHelpers.size === 0, 'the stop')
    expect(thread.state.live.helpers[0].status).toBe('stopped')
  })

  it('say when one couldn’t take your message', async () => {
    const { thread, gateway } = await open([{ subagent_id: 'sa-1', goal: 'Read', status: 'running' }])
    await until(() => thread.state.live.helpers.length === 1, 'the helper')
    thread.steerHelper('sa-1', '  only the last hour  ')
    const steer = await gateway.answer(1, 'subagent.steer', { status: 'rejected', subagent_id: 'sa-1', text: 'x' })
    expect(steer.text).toBe('only the last hour')
    await until(() => thread.busyHelpers.size === 0, 'the steer')
    expect(thread.state.live.helpers[0].steer).toBeUndefined()
    expect(thread.state.items.some((item) => item.content.kind === 'notice' && item.content.text.includes('couldn’t take your message'))).toBe(true)
  })

  it('offer no controls on a gateway without the list, and are taken as stopped with the reply', async () => {
    const { thread } = await open(null)
    thread.state.sendLocally('go')
    thread.apply(event('subagent.start', { subagent_id: 'sa-1', goal: 'Read' }))
    expect(thread.canControl(thread.state.live.helpers[0])).toBe(false)
    thread.apply(event('message.complete', { status: 'interrupted' }))
    expect(thread.state.live.helpers).toEqual([])
    expect(keptHelpers(thread.state).at(-1)?.map((helper) => helper.status)).toEqual(['stopped'])
  })

  it('stay when Stop finds nothing but Hermes still lists them', async () => {
    const { thread, gateway } = await open([{ subagent_id: 'sa-1', goal: 'Read', status: 'running' }])
    await until(() => thread.state.live.helpers.length === 1, 'the helper')
    thread.stopHelper('sa-1')
    await gateway.answer(1, 'subagent.interrupt', { found: false, subagent_id: 'sa-1' })
    await until(() => thread.busyHelpers.size === 0, 'the stop')
    expect(thread.state.live.helpers[0].status).toBe('running')
    expect(thread.state.items.some((item) => item.content.kind === 'viewNotice' && item.content.advanced.includes('can’t stop it from this chat'))).toBe(true)
  })

  it('that still run after Stop are the ones the list names', async () => {
    const { thread } = await open([])
    await until(() => thread.controlsHelpers, 'the list')
    thread.state.sendLocally('go')
    thread.apply(event('subagent.start', { subagent_id: 'a', goal: 'Read' }))
    thread.apply(event('subagent.start', { subagent_id: 'b', goal: 'Watch' }))
    gateways[0].helpers = [{ subagent_id: 'b', goal: 'Watch', status: 'running' }]
    // A helper that started after the list was asked for stays; these started before it.
    await new Promise((resolve) => setTimeout(resolve, 5))
    thread.apply(event('message.complete', { status: 'interrupted' }))
    await until(() => thread.state.live.helpers.map((helper) => helper.id).join() === 'b', 'the list after Stop')
  })
})
