import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FromMain, PanelAnswer, PanelSending } from '@/features/trials/desk'
import { QuickChat, readiness } from '@/features/trials/quickChat'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type ScriptedGateway, until } from '../chat/gateway'
import { openChat } from '../chat/play'

const gateways: ScriptedGateway[] = []
const chats: QuickChat[] = []
afterEach(() => {
  chats.splice(0).forEach((chat) => chat.newMessage())
  gateways.splice(0).forEach((gateway) => gateway.stop())
})

const juno = { id: 'juno', name: 'Juno', kind: 'agent', activity: 'idle' } as unknown as Contact
const idle = { session_id: 'local-chat', running: false, display_messages: [], pending: [] }

const modelWith = (thread: ChatThread) =>
  ({
    id: 'g1',
    isDemo: false,
    linkState: { kind: 'online' },
    orderedContacts: [juno],
    contacts: [juno],
    subscribe: () => () => undefined,
    openThread: () => undefined,
    thread: () => thread,
    openedThreads: () => [thread],
    room: () => null
  }) as unknown as GatewayModel

let seq = 0
beforeEach(() => {
  seq = 0
})
const event = (type: string, payload: Record<string, unknown> = {}) => ({ jsonrpc: '2.0', method: 'event', params: { type, session_id: 'local-chat', session_seq: ++seq, payload } })

async function panelFor(chat: unknown = idle) {
  const { gateway, thread } = await openChat(chat)
  gateways.push(gateway)
  const sendings: PanelSending[] = []
  const answers: PanelAnswer[] = []
  const quick = new QuickChat(
    () => modelWith(thread),
    (message: FromMain) => {
      if (message.is === 'sending') sendings.push(message.sending)
      if (message.is === 'answer') answers.push(message.answer)
    }
  )
  chats.push(quick)
  const send = (text: string) => quick.send({ id: text, bot: 'juno', text, files: [] })
  const replies = () => answers.at(-1)?.items.flatMap(({ content }) => (content.kind === 'assistant' ? [content.text] : [])) ?? []
  return { gateway, thread, quick, send, sendings, answers, replies }
}

describe('a message from the ⌥Space panel', () => {
  it('shows the reply once it’s whole, and the next one in the same conversation', async () => {
    const { gateway, send, sendings, answers, replies } = await panelFor()
    void send('What’s next?')
    expect((await gateway.answer(1, 'prompt.submit', { status: 'streaming' })).text).toBe('What’s next?')
    await until(() => answers.length > 0, 'the conversation')
    expect(sendings).toEqual([{ state: 'sent' }])
    expect(answers.at(-1)!.items.map(({ content }) => content.kind)).toEqual(['user'])
    gateway.deliver(event('message.start'))
    gateway.deliver(event('message.delta', { text: 'The launch' }))
    await until(() => answers.at(-1)!.working === 'Typing', 'that it’s writing')
    expect(JSON.stringify(answers)).not.toContain('The launch')
    expect(answers.at(-1)!.isAnswering).toBe(true)
    gateway.deliver(event('message.delta', { text: ', on Thursday.' }))
    gateway.deliver(event('message.complete', { status: 'complete', text: 'The launch, on Thursday.' }))
    await until(() => replies().length === 1 && !answers.at(-1)!.isAnswering, 'the end')
    expect(replies()).toEqual(['The launch, on Thursday.'])

    void send('And then?')
    await gateway.answer(2, 'prompt.submit', { status: 'streaming' })
    gateway.deliver(event('message.start'))
    gateway.deliver(event('message.complete', { status: 'complete', text: 'A rest.' }))
    await until(() => replies().length === 2, 'the second reply')
    expect(replies()).toEqual(['The launch, on Thursday.', 'A rest.'])
  })

  it('shows only what comes after it when it joins a reply under way', async () => {
    const running = { ...idle, running: true, execution_generation: 4, display_messages: [{ role: 'user', text: 'Start' }, { role: 'assistant', text: 'About the start' }], pending: [{ admission_id: 'adm-1', input_id: 'first', text: 'Start', status: 'started', controls: [], steering: false }] }
    const { gateway, send, answers } = await panelFor(running)
    void send('What’s next?')
    expect((await gateway.answer(1, 'session.steer', { status: 'queued' })).text).toBe('What’s next?')
    await until(() => answers.length > 0, 'the conversation')
    expect(JSON.stringify(answers)).not.toContain('About the start')
  })

  it('says nothing more once you write a new message', async () => {
    const { gateway, send, quick, answers } = await panelFor()
    void send('What’s next?')
    await gateway.answer(1, 'prompt.submit', { status: 'streaming' })
    await until(() => answers.length > 0, 'the conversation')
    quick.newMessage()
    const { length } = answers
    gateway.deliver(event('message.start'))
    gateway.deliver(event('message.delta', { text: 'Late' }))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(answers).toHaveLength(length)
  })

  it('stays in the box when that Bot is gone', async () => {
    const { quick, sendings } = await panelFor()
    await quick.send({ id: '1', bot: 'nobody', text: 'Hello', files: [] })
    expect(sendings).toEqual([{ state: 'stays', words: 'That Bot isn’t here any more. Pick another.' }])
  })

  it('goes now, waits for its chat, queues offline, or says why it can’t', () => {
    const chat = { canSend: false, isOffline: false, failure: null }
    expect(readiness({ ...chat, canSend: true })).toEqual({ kind: 'ready' })
    expect(readiness(chat)).toEqual({ kind: 'opening' })
    expect(readiness({ ...chat, isOffline: true, canHold: true })).toEqual({ kind: 'holds' })
    expect(readiness({ ...chat, isOffline: true })).toMatchObject({ kind: 'blocked', words: expect.stringContaining('you’re offline') })
    expect(readiness({ ...chat, failure: 'No such session' })).toEqual({ kind: 'blocked', words: 'No such session' })
    expect(readiness({ ...chat, roomServiceStopped: true }).kind).toBe('blocked')
  })
})
