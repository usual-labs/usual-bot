import { afterEach, describe, expect, it } from 'vitest'
import type { PanelReply } from '@/features/trials/desk'
import { quickSend } from '@/features/trials/quickSend'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type ScriptedGateway, until } from '../chat/gateway'
import { openChat } from '../chat/play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

const juno = { id: 'juno', name: 'Juno', kind: 'agent' } as unknown as Contact
const idle = { session_id: 'local-chat', running: false, display_messages: [], pending: [] }

const modelWith = (thread: ChatThread) => ({ isDemo: false, subscribe: () => () => undefined, openThread: () => undefined, thread: () => thread }) as unknown as GatewayModel

let seq = 0
const event = (type: string, payload: Record<string, unknown> = {}) => ({ jsonrpc: '2.0', method: 'event', params: { type, session_id: 'local-chat', session_seq: ++seq, payload } })

async function ask(chat: unknown = idle, method = 'prompt.submit', answer: unknown = { status: 'streaming' }) {
  const { gateway, thread } = await openChat(chat)
  gateways.push(gateway)
  const heard: PanelReply[] = []
  const stop = quickSend(modelWith(thread), juno, 'What’s next?', [], (reply) => heard.push(reply))
  const params = await gateway.answer(1, method, answer)
  return { gateway, thread, heard, stop, params }
}

describe('a message from the ⌥Space panel', () => {
  it('shows the reply as it comes, and stops at its end', async () => {
    seq = 0
    const { gateway, heard, params } = await ask()
    expect(params.text).toBe('What’s next?')
    expect(heard.at(-1)).toEqual({ state: 'waiting' })
    gateway.deliver(event('message.start'))
    gateway.deliver(event('message.delta', { text: 'The launch' }))
    await until(() => heard.at(-1)?.state === 'arriving', 'the first words')
    gateway.deliver(event('message.delta', { text: ', on Thursday.' }))
    gateway.deliver(event('message.complete', { status: 'complete', text: 'The launch, on Thursday.' }))
    await until(() => heard.at(-1)?.state === 'done', 'the end')
    expect(heard.at(-1)).toEqual({ state: 'done', text: 'The launch, on Thursday.' })
    // The next reply in that chat is somebody else's.
    const { length } = heard
    gateway.deliver(event('message.start'))
    gateway.deliver(event('message.delta', { text: 'Later' }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(heard).toHaveLength(length)
  })

  it('joins a reply under way, and shows only what comes after it', async () => {
    seq = 0
    const running = { ...idle, running: true, execution_generation: 4, display_messages: [{ role: 'user', text: 'Start' }, { role: 'assistant', text: 'About the start' }], pending: [{ admission_id: 'adm-1', input_id: 'first', text: 'Start', status: 'started', controls: [], steering: false }] }
    const { gateway, heard, params } = await ask(running, 'session.steer', { status: 'queued' })
    expect(params.text).toBe('What’s next?')
    gateway.deliver(event('message.delta', { text: 'The launch' }))
    gateway.deliver(event('message.complete', { status: 'complete', text: 'The launch' }))
    await until(() => heard.at(-1)?.state === 'done', 'the end')
    expect(heard.at(-1)).toEqual({ state: 'done', text: 'The launch' })
    expect(heard.some((reply) => 'text' in reply && reply.text.includes('About the start'))).toBe(false)
  })

  it('says nothing more once another message took its place', async () => {
    seq = 0
    const { gateway, heard, stop } = await ask()
    const { length } = heard
    stop()
    gateway.deliver(event('message.start'))
    gateway.deliver(event('message.delta', { text: 'Late' }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(heard).toHaveLength(length)
  })
})
