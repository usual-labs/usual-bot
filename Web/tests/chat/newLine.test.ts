/** Where the NEW line goes, and what counts as unread when a chat opens. */
import { afterEach, describe, expect, it } from 'vitest'
import { ChatThread, type ThreadContext } from '@/model/chat/ChatThread'
import { type NewLine, newLineItem, type ReadableItem } from '@/model/chat/readState'
import { ThreadState } from '@/model/chat/threadState'
import type { CachedThread } from '@/model/chat/cachedThread'
import { chatOn, eventFrame, ScriptedGateway, until } from './gateway'
import { openChat, readyFrame } from './play'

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

describe('leaving a chat', () => {
  it('clears the line when it’s shown again, unless replies came while it was away', () => {
    const thread = sample()
    thread.lastViewed = 1_000_000
    thread.unreadCount = 2
    thread.isVisible = true
    thread.opened()
    thread.isVisible = false
    thread.left()
    thread.isVisible = true
    thread.opened(true)
    expect(thread.newLine).toBeNull()
    expect(thread.openingLine).toBeNull()

    thread.isVisible = false
    thread.left()
    thread.lastViewed = 1_250_000
    thread.unreadCount = 1
    expect(newLineItem(thread.openingLine!, thread.readableItems())).toBe(3)
    thread.opened(true)
    thread.isVisible = true
    expect(lineItem(thread)).toBe(3)
  })

  it('keeps the line in a window of its own, and when the window only went behind another', () => {
    const thread = sample()
    thread.lastViewed = 1_000_000
    thread.unreadCount = 2
    thread.isVisible = true
    thread.opened()
    thread.opened(true)
    expect(lineItem(thread)).toBe(2)
    // Still on screen elsewhere.
    thread.left()
    expect(lineItem(thread)).toBe(2)
    thread.isVisible = false
    thread.isVisible = true
    expect(lineItem(thread)).toBe(2)
  })

  it('opens at the same place whichever comes first: the view, or the chat being looked at', () => {
    for (const viewFirst of [true, false]) {
      const thread = sample()
      thread.lastViewed = 1_250_000
      thread.unreadCount = 1
      if (viewFirst) thread.opened()
      thread.isVisible = true
      expect(newLineItem(thread.openingLine!, thread.readableItems())).toBe(3)
      if (!viewFirst) thread.opened()
      expect(newLineItem(thread.openingLine!, thread.readableItems())).toBe(3)
    }
  })

  it('keeps the line Mark as Unread left', () => {
    const thread = sample()
    thread.isVisible = true
    thread.markUnread(thread.readableItems()[1])
    thread.isVisible = false
    thread.isVisible = true
    thread.opened()
    thread.isVisible = false
    thread.left()
    thread.isVisible = true
    thread.opened(true)
    expect(lineItem(thread)).toBe(1)
  })
})

describe('a chat that comes on screen before its replies loaded', () => {
  const gateways: ScriptedGateway[] = []
  afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

  const saved = { lastViewed: 1_000_000, unreadCount: 0 } as CachedThread
  const resumed = (newer: number) => ({
    session_id: 'local-chat',
    running: false,
    display_messages: [
      { role: 'assistant', text: 'Old', timestamp: 900 },
      { role: 'user', text: 'Question', timestamp: 950 },
      ...Array.from({ length: newer }, (_, index) => ({ role: 'assistant', text: `New ${index + 1}`, timestamp: 1_200 + index * 100 }))
    ]
  })

  async function waiting() {
    const gateway = new ScriptedGateway()
    gateways.push(gateway)
    await gateway.connect(readyFrame)
    const { thread } = chatOn(gateway, 'scribe', {}, saved)
    const load = async (newer: number) => {
      const asked = gateway.sent.length
      thread.open('local-chat')
      await gateway.answer(asked, 'session.resume', resumed(newer))
      await until(() => thread.isAttached, 'the chat to attach')
    }
    return { thread, load, gateway }
  }
  const text = (thread: ChatThread) => {
    const id = lineItem(thread)
    const content = thread.state.items.find((item) => item.id === id)?.content
    return content && 'text' in content ? content.text : null
  }

  it('gets its line from the first load, once', async () => {
    const { thread, load } = await waiting()
    thread.isVisible = true
    expect(thread.newLine).toBeNull()
    await load(2)
    expect(text(thread)).toBe('New 1')
    expect(thread.openingLine).toEqual(thread.newLine)
    expect(thread.lineLoads).toBe(1)
    expect(thread.unreadCount).toBe(0)
  })

  it('gets none after you sent something, or left', async () => {
    const sent = await waiting()
    sent.thread.isVisible = true
    sent.thread.send('Anything new?')
    await sent.load(2)
    expect(sent.thread.newLine).toBeNull()

    const left = await waiting()
    left.thread.isVisible = true
    left.thread.isVisible = false
    await left.load(2)
    expect(left.thread.lineLoads).toBe(0)
  })

  it('goes above what came after a read elsewhere', async () => {
    const { thread, load } = await waiting()
    thread.isVisible = true
    thread.adoptRead(1_250_000)
    await load(2)
    expect(text(thread)).toBe('New 2')
  })

  it('gets its line when it looked attached, on a link that was dead', async () => {
    const { thread, load } = await waiting()
    await load(0)
    thread.lastViewed = 1_000_000
    thread.isVisible = true
    expect(thread.newLine).toBeNull()
    thread.detach()
    await load(2)
    expect(text(thread)).toBe('New 1')
    expect(thread.lineLoads).toBe(1)
  })

  it('keeps the line it had when more comes with the next load', async () => {
    const { thread, load } = await waiting()
    await load(1)
    expect(thread.unreadCount).toBe(1)
    thread.isVisible = true
    thread.detach()
    await load(2)
    expect(text(thread)).toBe('New 1')
    expect(thread.lineLoads).toBe(0)
  })

  it('isn’t moved by a compaction, which stamps every reply it keeps with its own time', async () => {
    const { thread, gateway } = await waiting()
    thread.lastViewed = 2_000_000
    thread.isVisible = true
    const asked = gateway.sent.length
    thread.open('local-chat')
    await gateway.answer(asked, 'session.resume', {
      session_id: 'local-chat',
      running: false,
      display_messages: [
        { role: 'user', text: 'Schedule it', timestamp: 1_000 },
        { role: 'tool', name: 'terminal', timestamp: 9_000.447 },
        { role: 'assistant', text: 'Done', timestamp: 9_000.447001 },
        { role: 'user', text: 'Thanks', timestamp: 1_500 },
        { role: 'assistant', text: 'Any time', timestamp: 9_000.447002 },
        { role: 'user', text: 'Anything on the news?', timestamp: 8_900 },
        { role: 'assistant', text: 'The news', timestamp: 9_010 }
      ]
    })
    await until(() => thread.isAttached, 'the chat to attach')
    expect(text(thread)).toBe('The news')
    expect(thread.readableItems().find((item) => item.text === 'Done')?.date).toBe(1_000_000)
  })

  it('places nothing from a later load', async () => {
    const { thread, load } = await waiting()
    thread.isVisible = true
    await load(0)
    expect(thread.readBeforeLoad).toBeNull()
    expect(thread.lineLoads).toBe(0)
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
