/**
 * Hermes 1.0's session calls through the real link and canonical channel: they name the Bot's
 * profile as HermesKit's do, and their refusals read as HermesKit's (`JSONRPCChannel+Canonical`).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { describeRefusal, GatewayRPCError } from '@/gateway/channel'
import { openBotChat } from '@/model/chat/botChat'
import { ScriptedGateway } from './gateway'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

/** Scout's chat `local-1`, attached. */
async function attach() {
  const gateway = new ScriptedGateway()
  gateways.push(gateway)
  await gateway.connect({ jsonrpc: '2.0', method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true } } })
  const opened = openBotChat('scout', 'local-1', gateway.link)
  await gateway.answer(0, 'session.resume', { session_id: 'local-1', running: false, execution_generation: 3, revision: 5, subscription_id: 'sub-1', replay_epoch: 'e1', last_sequence: 0, display_messages: [] })
  await opened
  const call = (method: string, params: Record<string, unknown>) => gateway.link.request<Record<string, unknown>>(method, params)
  return { gateway, call }
}

describe('Hermes 1.0 session calls', () => {
  it('name the Bot’s profile next to the chat', async () => {
    const { gateway, call } = await attach()
    const methods = ['prompt.resume_queue', 'process.kill', 'process.stop', 'session.export', 'subagent.tail', 'subagent.steer', 'subagent.interrupt', 'session.worktrees']
    for (const [index, method] of methods.entries()) {
      const answered = call(method, { session_id: 'local-1' })
      expect((await gateway.answer(index + 1, method)).profile, method).toBe('scout')
      await answered
    }
    // The fake answers `subagent.list` itself, as the chat asks it on every attach.
    gateway.helpers = []
    await call('subagent.list', { session_id: 'local-1' })
    expect(gateway.helperReads.at(-1)?.profile).toBe('scout')
  })

  it('say why an export was refused', async () => {
    const { gateway, call } = await attach()
    const failed = call('session.export', { session_id: 'local-1' }).catch((error: unknown) => error)
    await gateway.answer(1, 'session.export', undefined, { code: 4000, message: 'export_too_large', data: { reason: 'export_too_large' } })
    const error = await failed
    expect(error).toBeInstanceOf(GatewayRPCError)
    expect((error as Error).message).toBe('This chat is too long for Hermes to export.')
  })

  it('ask to try a full queue again in a moment', () => {
    expect(describeRefusal('queue_full')).toBe('Too many messages are waiting. Try again in a moment.')
  })
})
