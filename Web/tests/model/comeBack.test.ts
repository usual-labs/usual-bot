/** The app back on screen from a freeze: what came meanwhile is told only now, and is where its chat goes. */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { ChatThread } from '@/model/chat/ChatThread'
import { newLineItem } from '@/model/chat/readState'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { FakeLink, fakeHTTP, fakeSharedStore, settle } from './fakes'

const made: GatewayModel[] = []
afterEach(() => made.splice(0).forEach((model) => model.stop()))

class PingedLink extends FakeLink {
  answer: (isAlive: boolean) => void = () => {}
  probe = () => new Promise<boolean>((resolve) => (this.answer = resolve))
}

type Page = { pageChanged(visible: boolean, focused: boolean): void }

/** A chat on screen and attached, then the app away. */
async function away() {
  const link = new PingedLink()
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http: fakeHTTP({}),
    sharedStore: fakeSharedStore(),
    makeThread: (context, id, cached) => new ChatThread(context, id, cached)
  })
  made.push(model)
  link.status = 'online'
  const thread = model.thread('scout')
  thread.sessionId = 's'
  thread.phase = 'ready'
  model.setVisibleContact('scout')
  const page = model as unknown as Page
  page.pageChanged(false, false)
  await settle()
  const reply = (text: string) => {
    thread.apply({ type: 'message.start', session_id: 's', payload: {} } as never)
    thread.apply({ type: 'message.complete', session_id: 's', payload: { text, status: 'complete' } } as never)
  }
  // A moment later than the last look: the clock may not have moved.
  thread.lastViewed = Date.now() - 1_000
  const back = () => page.pageChanged(true, true)
  const line = () => {
    const id = thread.newLine && newLineItem(thread.newLine, thread.readableItems())
    return thread.readableItems().find((item) => item.id === id)?.text ?? null
  }
  return { link, model, thread, reply, back, line }
}

describe('back on screen', () => {
  it('goes to a reply that was told before', async () => {
    const { thread, reply, back, line } = await away()
    reply('While away')
    back()
    expect(line()).toBe('While away')
    expect(thread.lineLoads).toBe(1)
  })

  it('goes to the first told before the gateway answers', async () => {
    const { link, thread, reply, back, line } = await away()
    back()
    reply('While away')
    reply('And another')
    expect(line()).toBeNull()
    link.answer(true)
    await settle()
    expect(line()).toBe('While away')
    expect(thread.lineLoads).toBe(1)
  })

  it('leaves you at one you watched arrive', async () => {
    const { link, thread, reply, back, line } = await away()
    back()
    link.answer(true)
    await settle()
    reply('Just now')
    expect(line()).toBeNull()
    expect(thread.lineLoads).toBe(0)
  })

  it('waits for the next link when this one was dead', async () => {
    const { link, thread, back } = await away()
    back()
    link.answer(false)
    await settle()
    expect(thread.lineLoads).toBe(0)
    expect(thread.readBeforeLoad).not.toBeNull()
  })
})
