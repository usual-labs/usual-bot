/**
 * Port of NewLineTests.swift and ChatThreadTests.swift's unread cases: where the NEW line goes,
 * and what counts as unread when a chat opens.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ChatThread, type ThreadContext } from '@/model/chat/ChatThread'
import { type NewLine, newLineItem, type ReadableItem } from '@/model/chat/readState'
import { ThreadState } from '@/model/chat/threadState'
import { eventFrame, type ScriptedGateway, until } from './gateway'
import { openChat } from './play'

const items: ReadableItem[] = [
  { id: 0, kind: 'assistant', text: 'Old', date: 900_000 },
  { id: 1, kind: 'user', text: 'Question', date: 1_100_000 },
  { id: 2, kind: 'assistant', text: 'New 1', date: 1_200_000 },
  { id: 3, kind: 'assistant', text: 'New 2', date: 1_300_000 }
]

/** The same messages as the gateway sends them, numbered 0 to 3. */
const history = [
  { role: 'assistant', text: 'Old', timestamp: 900 },
  { role: 'user', text: 'Question', timestamp: 1_100 },
  { role: 'assistant', text: 'New 1', timestamp: 1_200 },
  { role: 'assistant', text: 'New 2', timestamp: 1_300 }
]

const since = (count: number, date: number | null): NewLine | null => (count > 0 ? { kind: 'since', date, count } : null)

function offline(): ThreadContext {
  return {
    gatewayId: 'gw',
    isDemo: false,
    link: () => null,
    profile: () => 'atlas',
    wasRead: () => undefined,
    openEnded: () => undefined,
    earlyEvents: () => [],
    sidebarChanged: () => undefined,
    alert: () => undefined,
    alertWithdrawn: () => undefined,
    chatOpened: () => undefined
  }
}

function sample() {
  const thread = new ChatThread(offline(), 'atlas')
  thread.state = ThreadState.fromHistory(history.map((message) => ({ ...message, reactions: [] })), false)
  return thread
}

const lineItem = (thread: ChatThread) => (thread.newLine ? newLineItem(thread.newLine, thread.readableItems()) : null)

describe('the NEW line', () => {
  it('goes above the first reply after you last looked', () => {
    expect(newLineItem(since(2, 1_000_000)!, items)).toBe(2)
  })

  it('counts back from the newest without a read time', () => {
    expect(newLineItem(since(1, null)!, items)).toBe(3)
    expect(newLineItem(since(9, null)!, items)).toBe(0)
  })

  it('isn’t there with nothing unread', () => {
    expect(since(0, Date.now())).toBeNull()
  })

  it('stays while you read, as the chat comes on screen again', () => {
    const thread = sample()
    thread.lastViewed = 1_000_000
    thread.unreadCount = 2

    thread.isVisible = true
    expect(thread.unreadCount).toBe(0)
    expect(lineItem(thread)).toBe(2)
    // Still on screen: the line stays where it was.
    thread.isVisible = true
    expect(lineItem(thread)).toBe(2)

    thread.opened()
    expect(lineItem(thread)).toBe(2)

    // The window went behind another and came back, nothing new meanwhile: the line stays.
    thread.isVisible = false
    thread.isVisible = true
    expect(lineItem(thread)).toBe(2)

    // Opened again later with nothing new: no line.
    thread.isVisible = false
    thread.isVisible = true
    thread.opened()
    expect(thread.newLine).toBeNull()
  })

  it('goes on the next opening after new replies moved it', () => {
    const thread = sample()
    thread.lastViewed = 1_250_000
    thread.unreadCount = 1
    thread.isVisible = true
    thread.opened()
    // Back to the window with a reply unread, then to another chat and back with none.
    thread.isVisible = false
    thread.unreadCount = 1
    thread.isVisible = true
    thread.isVisible = false
    thread.isVisible = true
    thread.opened()
    expect(thread.newLine).toBeNull()
  })

  it('is placed when the chat opens before it comes on screen', () => {
    const thread = sample()
    thread.lastViewed = 1_000_000
    thread.unreadCount = 2
    thread.opened()
    thread.isVisible = true
    expect(lineItem(thread)).toBe(2)
  })

  it('goes above the message Mark as Unread was chosen on', () => {
    const thread = sample()
    thread.isVisible = true
    thread.markUnread(thread.readableItems()[1])
    thread.isVisible = false

    thread.isVisible = true
    thread.opened()
    expect(lineItem(thread)).toBe(1)
  })
})

describe('unread replies', () => {
  const gateways: ScriptedGateway[] = []
  afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

  it('counts replies since you last looked', async () => {
    const { thread, gateway } = await openChat({ session_id: 'local-chat', running: false, display_messages: history }, undefined, { lastViewed: 1_000_000, unreadCount: 0 })
    gateways.push(gateway)
    expect(thread.unreadCount).toBe(2)

    gateway.deliver(eventFrame('message.start'))
    gateway.deliver(eventFrame('message.complete', { status: 'complete', text: 'Live reply' }))
    await until(() => thread.unreadCount === 3, 'the live reply to count')

    thread.isVisible = true
    expect(thread.unreadCount).toBe(0)
    gateway.deliver(eventFrame('message.start'))
    gateway.deliver(eventFrame('message.complete', { status: 'complete', text: 'Seen reply' }))
    await until(() => !thread.state.isRunning && thread.state.items.length === 6, 'the seen reply')
    expect(thread.unreadCount).toBe(0)
  })

  it('has nothing unread the first time a chat is seen', async () => {
    const { thread, gateway } = await openChat({ session_id: 'local-chat', running: false, display_messages: [{ role: 'assistant', text: 'Hi', timestamp: 1_200 }] })
    gateways.push(gateway)
    expect(thread.unreadCount).toBe(0)
  })

  it('doesn’t tell the gateway a chat first seen off screen was read', async () => {
    // A new browser keeps every Bot's chat attached: telling the gateway would clear what's unread
    // on your other devices for chats nobody looked at.
    const { thread, gateway, heard } = await openChat({ session_id: 'local-chat', running: false, display_messages: [{ role: 'assistant', text: 'Hi', timestamp: 1_200 }] })
    gateways.push(gateway)
    expect(thread.lastViewed).not.toBeNull()
    expect(heard.reads).toBe(0)
    thread.isVisible = true
    expect(heard.reads).toBe(1)
  })
})
