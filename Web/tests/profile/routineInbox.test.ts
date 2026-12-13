/**
 * Port of RoutineInboxTests.swift: routine results filed in the Inbox, read and unread across
 * Bots, and a reply that carries a run on.
 */
import { describe, expect, it } from 'vitest'
import { GatewayRPCError } from '@/gateway/channel'
import type { Link } from '@/gateway/link'
import { GatewayInbox, type InboxBackend, type InboxResult, parseInboxResult, resultLine, RoutineInbox, storedHistory } from '@/model/routines/inbox'
import { DemoInbox } from '@/demo/inbox'

const now = 1_796_713_200_000

const result = (overrides: Partial<InboxResult> = {}): InboxResult => ({
  profile: 'atlas',
  sessionId: 's1',
  routineId: 'papers',
  routineName: 'Papers',
  delivered: now,
  preview: 'Two worth reading',
  unread: true,
  running: false,
  ...overrides
})

/** An Inbox whose lists come from a map; a profile not in it has no Inbox. */
class FakeInbox implements InboxBackend {
  marks: Array<[string, boolean]> = []
  refuse = false
  constructor(public lists: Map<string, InboxResult[]>) {}
  async list(profile: string) {
    return this.lists.get(profile)?.map((item) => ({ ...item })) ?? null
  }
  async mark(item: InboxResult, read: boolean) {
    this.marks.push([item.sessionId, read])
    if (this.refuse) throw new Error('no')
  }
  async messages() {
    return []
  }
  attach(): never {
    throw new Error('unused')
  }
  async submit() {
    return null
  }
  async detach() {}
}

describe('an Inbox result', () => {
  it('reads an inbox.list item, in ms', () => {
    const parsed = parseInboxResult({ session_id: 's9', delivered_at: 1_796_713_200, job_id: 'j', job_name: 'Brief', preview: 'Hi', unread: true, running: false }, 'ops')
    expect(parsed).toEqual({ profile: 'ops', sessionId: 's9', routineId: 'j', routineName: 'Brief', delivered: now, preview: 'Hi', unread: true, running: false })
    expect(parseInboxResult({ session_id: 's9' }, 'ops')).toBeNull()
    expect(parseInboxResult({ session_id: 's9', delivered_at: 1, job_name: ' ' }, 'ops')?.routineName).toBe('Routine')
  })

  it('says its outcome in one plain line', () => {
    expect(resultLine(result({ preview: '**Two** worth reading' }))).toBe('Two worth reading')
    expect(resultLine(result({ preview: '' }))).toBe('Finished with nothing to say.')
    expect(resultLine(result({ running: true }))).toBe('Still running.')
  })

  it('reads a stored message as history, in seconds', () => {
    expect(storedHistory({ role: 'assistant', content: 'Done', timestamp: 1_796_713_200 })).toEqual({ role: 'assistant', text: 'Done', timestamp: 1_796_713_200, reactions: [] })
    expect(storedHistory({ role: 'tool', content: 'ok', tool_name: 'web_search' })).toMatchObject({ role: 'tool', name: 'web_search' })
    expect(storedHistory({ role: 'user', content: 'x', display_kind: 'hidden' })).toBeNull()
  })
})

describe('the Inbox', () => {
  it('lists every Bot’s results newest first, and only Bots that have one', async () => {
    const backend = new FakeInbox(
      new Map([
        ['atlas', [result({ sessionId: 'a', delivered: now - 1000 })]],
        ['ops', [result({ profile: 'ops', sessionId: 'b', delivered: now, unread: false })]]
      ])
    )
    const inbox = new RoutineInbox(backend)
    await inbox.refresh(['atlas', 'ops', 'old'])
    expect(inbox.results.map((item) => item.sessionId)).toEqual(['b', 'a'])
    expect([...inbox.profiles]).toEqual(['atlas', 'ops'])
    expect(inbox.unreadCount).toBe(1)
    expect(inbox.isAvailable).toBe(true)
  })

  it('is hidden on a gateway without one', async () => {
    const inbox = new RoutineInbox(new FakeInbox(new Map()))
    await inbox.refresh(['atlas'])
    expect(inbox.phase).toBe('ready')
    expect(inbox.isAvailable).toBe(false)
  })

  it('marks at once, keeps the mark through a stale list, and puts it back when refused', async () => {
    const backend = new FakeInbox(new Map([['atlas', [result()]]]))
    const inbox = new RoutineInbox(backend)
    await inbox.refresh(['atlas'])
    inbox.mark(inbox.results[0]!)
    expect(inbox.unreadCount).toBe(0)
    // The gateway hasn't caught up yet.
    await inbox.refresh(['atlas'])
    expect(inbox.unreadCount).toBe(0)
    expect(backend.marks).toEqual([['s1', true]])

    backend.refuse = true
    inbox.mark(inbox.results[0]!, false)
    expect(inbox.unreadCount).toBe(1)
    await Promise.resolve()
    await Promise.resolve()
    expect(inbox.unreadCount).toBe(0)
  })

  it('opens a result read, and one at a time', async () => {
    const backend = new FakeInbox(new Map([['atlas', [result(), result({ sessionId: 's2', unread: false })]]]))
    const inbox = new RoutineInbox(backend)
    await inbox.refresh(['atlas'])
    const first = inbox.open(inbox.results[0]!)
    expect(inbox.results[0]!.unread).toBe(false)
    expect(inbox.open(inbox.results[0]!)).toBe(first)
    inbox.open(inbox.results[1]!)
    expect(inbox.chat?.result.sessionId).toBe('s2')
    inbox.clear()
    expect(inbox.chat).toBeNull()
    expect(inbox.results).toEqual([])
  })

  it('takes a gateway without inbox.list as having none', async () => {
    const link = {
      request: async () => {
        throw new GatewayRPCError(-32601, 'method not found')
      }
    } as unknown as Link
    expect(await new GatewayInbox(() => link, () => null).list('atlas')).toBeNull()
    const failing = { request: async () => Promise.reject(new GatewayRPCError(5000, 'broken')) } as unknown as Link
    await expect(new GatewayInbox(() => failing, () => null).list('atlas')).rejects.toThrow('broken')
  })
})

describe('replying to a result', () => {
  it('reads the run, then carries it on with the Bot', async () => {
    const demo = new DemoInbox(now, 0)
    const inbox = new RoutineInbox(demo)
    await inbox.refresh(['atlas', 'ops'])
    expect(inbox.results.map((item) => item.sessionId)).toEqual(['papers-1', 'papers-0', 'backups-1'])
    const chat = inbox.open(inbox.results[0]!)
    expect(chat.canReply).toBe(false)
    await chat.load()
    expect(chat.state.items).toHaveLength(2)
    expect(chat.canReply).toBe(true)
    await chat.reply('  Tell me more about the first  ')
    expect(chat.sessionId).toBe('papers-1')
    expect(chat.problem).toBeNull()
    const texts = chat.state.items.map((item) => ('text' in item.content ? item.content.text : null))
    expect(texts.slice(2)).toEqual(['Tell me more about the first', 'Picking this up from the run. I’ll look into it and tell you here.'])
    expect(chat.state.isRunning).toBe(false)
  })

  it('doesn’t reply while the run is going', async () => {
    const chat = new RoutineInbox(new DemoInbox(now, 0)).open(result({ running: true, unread: false }))
    await chat.load()
    expect(chat.canReply).toBe(false)
  })
})
