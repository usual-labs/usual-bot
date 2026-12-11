/** Port of HermesKitTests/ReadSyncTests.swift: read state shared through the gateway, and a chat's own. */
import { describe, expect, it } from 'vitest'
import { GatewayHTTPFailure, type GatewayHTTP } from '@/gateway/http'
import type { ThreadContext } from '@/model/chat/ChatThread'
import type { ReadableItem } from '@/model/chat/readState'
import { ReadSync } from '@/model/readSync'
import { TestThread } from './fakes'

/** A gateway's answers for one Bot Chat's read state. */
class ReadGateway {
  revision = 3
  /** `null` is a chat never marked. */
  lastReadAt: number | null = null
  keepsReadTimes = true
  conflicts = 0
  paths: string[] = []
  bodies: Array<Record<string, unknown>> = []

  http: GatewayHTTP = async <T>(path: string, init: { method?: string; body?: unknown } = {}) => {
    const method = init.method ?? 'GET'
    this.paths.push(`${method} ${path.split('?')[0]}`)
    if (path.includes('/mutation-snapshot')) return { session_id: 'chat-1', exists: true, runtime_revision: this.revision } as T
    if (method === 'PATCH') {
      const body = init.body as Record<string, unknown>
      this.bodies.push(body)
      this.revision++
      if (this.conflicts > 0) {
        this.conflicts--
        throw new GatewayHTTPFailure(409, 'revision_conflict (HTTP 409)', { detail: 'revision_conflict' })
      }
      this.lastReadAt = body.unread ? 0 : 300
      return { ok: true, revision: this.revision, unread: body.unread } as T
    }
    return (this.keepsReadTimes ? { id: 'chat-1', system_prompt: '…', last_read_at: this.lastReadAt } : { id: 'chat-1', system_prompt: '…' }) as T
  }
}

const reply = (id: string, seconds: number): ReadableItem => ({ id, kind: 'assistant', text: id, date: seconds * 1000 })

function context(overrides: Partial<ThreadContext> = {}): ThreadContext {
  return {
    gatewayId: 'gw',
    isDemo: false,
    link: () => null,
    profile: () => 'ops',
    wasRead: () => undefined,
    openEnded: () => undefined,
    earlyEvents: () => [],
    sidebarChanged: () => undefined,
    alert: () => undefined,
    alertWithdrawn: () => undefined,
    chatOpened: () => undefined,
    ...overrides
  }
}

/** A chat with replies at 100 and 200 s, the last two unread here. */
function makeSync(unread = 2) {
  const gateway = new ReadGateway()
  let sync: ReadSync | null = null
  const thread = new TestThread(context({ wasRead: () => sync?.markRead('ops') }), 'ops')
  thread.items = [{ id: 'q', kind: 'user', text: 'Status?', date: 50_000 }, reply('Deploying', 100), reply('Done', 200)]
  thread.unreadCount = unread
  sync = new ReadSync(() => gateway.http, () => [{ thread, storedId: 'chat-1', profile: 'ops' }])
  const cleared: string[] = []
  sync.cleared = (id) => cleared.push(id)
  return { sync, thread, gateway, cleared }
}

describe('read state shared through the gateway', () => {
  it('tells the gateway a chat was read, once', async () => {
    const { sync, thread, gateway } = makeSync()
    sync.markRead('ops')
    await sync.settled()
    expect(gateway.paths).toEqual(['GET /api/sessions/chat-1/mutation-snapshot', 'PATCH /api/sessions/chat-1'])
    expect(gateway.bodies[0]).toMatchObject({ unread: false, expected_revision: 3, profile: 'ops' })
    expect(typeof gateway.bodies[0].request_id).toBe('string')
    expect(thread.readOnGateway).toBe(200_000)
    sync.markRead('ops')
    await sync.settled()
    expect(gateway.paths).toHaveLength(2)
  })

  it('writes a new reply at the revision the last write left', async () => {
    const { sync, thread, gateway } = makeSync()
    sync.markRead('ops')
    await sync.settled()
    thread.items = [reply('Done', 200), reply('Also this', 300)]
    sync.markRead('ops')
    await sync.settled()
    expect(gateway.paths.filter((path) => path.endsWith('mutation-snapshot'))).toHaveLength(1)
    expect(gateway.bodies.at(-1)?.expected_revision).toBe(4)
  })

  it('tries a write that lost a race once more', async () => {
    const { sync, thread, gateway } = makeSync()
    gateway.conflicts = 1
    sync.markRead('ops')
    await sync.settled()
    expect(gateway.paths).toEqual([
      'GET /api/sessions/chat-1/mutation-snapshot',
      'PATCH /api/sessions/chat-1',
      'GET /api/sessions/chat-1/mutation-snapshot',
      'PATCH /api/sessions/chat-1'
    ])
    expect(gateway.bodies.at(-1)?.expected_revision).toBe(4)
    expect(thread.readOnGateway).not.toBeNull()
  })

  it('stops counting a chat read elsewhere', async () => {
    const { sync, thread, gateway, cleared } = makeSync()
    gateway.lastReadAt = 250
    sync.somethingChanged()
    await sync.settled()
    expect(thread.unreadCount).toBe(0)
    expect(cleared).toEqual(['ops'])
    expect(gateway.paths).toEqual(['GET /api/sessions/chat-1/mutation-snapshot', 'GET /api/sessions/chat-1'])
  })

  it('keeps a reply after the read unread', async () => {
    const { sync, thread, gateway, cleared } = makeSync()
    gateway.lastReadAt = 150
    sync.somethingChanged()
    await sync.settled()
    expect(thread.unreadCount).toBe(1)
    expect(cleared).toEqual([])
  })

  it('reads the whole record only when the revision moved', async () => {
    const { sync, gateway } = makeSync()
    gateway.lastReadAt = 150
    sync.somethingChanged()
    await sync.settled()
    sync.somethingChanged()
    await sync.settled()
    expect(gateway.paths.filter((path) => path === 'GET /api/sessions/chat-1')).toHaveLength(1)
    gateway.revision = 9
    sync.somethingChanged()
    await sync.settled()
    expect(gateway.paths.filter((path) => path === 'GET /api/sessions/chat-1')).toHaveLength(2)
  })

  it('keeps the count of a chat marked unread elsewhere', async () => {
    const { sync, thread, gateway } = makeSync()
    gateway.lastReadAt = 0
    sync.somethingChanged()
    await sync.settled()
    expect(thread.unreadCount).toBe(2)
    expect(thread.isMarkedUnread).toBe(true)
  })

  it('looks at read chats less often', async () => {
    const { sync, thread, gateway } = makeSync(0)
    gateway.lastReadAt = 250
    sync.somethingChanged()
    await sync.settled()
    expect(gateway.paths).toHaveLength(2)
    gateway.revision++
    gateway.lastReadAt = 260
    sync.somethingChanged()
    await sync.settled()
    expect(gateway.paths).toHaveLength(2)
    thread.unreadCount = 1
    sync.look()
    await sync.settled()
    expect(thread.unreadCount).toBe(0)
  })

  it('tells the gateway about Mark as Unread, and opening undoes it', async () => {
    const { sync, thread, gateway } = makeSync(0)
    sync.markRead('ops')
    await sync.settled()
    thread.markUnread(null)
    sync.markUnread('ops')
    await sync.settled()
    expect(gateway.bodies.at(-1)).toMatchObject({ unread: true, expected_revision: 4 })
    expect(thread.isMarkedUnread).toBe(true)

    // Still on screen, a new reply doesn't read it.
    const writes = gateway.bodies.length
    thread.isVisible = true
    thread.items = [reply('Done', 200), reply('More', 400)]
    sync.markRead('ops')
    await sync.settled()
    expect(gateway.bodies).toHaveLength(writes)
    expect(thread.isMarkedUnread).toBe(true)

    // Opening it afresh does.
    thread.opened()
    await sync.settled()
    expect(thread.isMarkedUnread).toBe(false)
    expect(gateway.bodies.at(-1)?.unread).toBe(false)
  })

  it('sends again a mark that didn’t reach the gateway', async () => {
    const { sync, thread, gateway } = makeSync(0)
    gateway.lastReadAt = 100
    thread.markUnread(null)
    sync.somethingChanged()
    await sync.settled()
    expect(thread.isMarkedUnread).toBe(true)
    expect(gateway.bodies.at(-1)?.unread).toBe(true)
  })

  it('clears the mark on Mark as Read and tells the gateway', async () => {
    const { sync, thread, gateway } = makeSync()
    thread.markUnread(null)
    sync.markUnread('ops')
    await sync.settled()
    thread.markRead()
    await sync.settled()
    expect(thread.isMarkedUnread).toBe(false)
    expect(thread.unreadCount).toBe(0)
    expect(gateway.bodies.at(-1)?.unread).toBe(false)
  })

  it('leaves a gateway without read times alone', async () => {
    const { sync, thread, gateway } = makeSync()
    gateway.keepsReadTimes = false
    sync.somethingChanged()
    await sync.settled()
    expect(sync.isUnsupported).toBe(true)
    expect(thread.unreadCount).toBe(2)
    sync.markRead('ops')
    await sync.settled()
    expect(gateway.paths).toHaveLength(2)
  })
})

describe('a chat’s own read state', () => {
  it('counts opening a chat as reading it', () => {
    let reads = 0
    const thread = new TestThread(context({ wasRead: () => reads++ }), 'forge')
    thread.unreadCount = 1
    thread.isVisible = true
    expect(reads).toBe(1)
    expect(thread.unreadCount).toBe(0)
  })

  it('goes back to the message it was marked from', () => {
    const thread = new TestThread(context(), 'forge')
    thread.items = [{ id: 'q', kind: 'user', text: 'Status?', date: 50_000 }, reply('Deploying', 100), reply('Done', 200)]
    thread.markUnread(thread.items[1])
    // The gateway's copy numbers its items afresh.
    thread.items = [{ id: 'x', kind: 'user', text: 'Hi', date: 10_000 }, { ...thread.items[0], id: 'q2' }, { ...thread.items[1], id: 'd2' }, { ...thread.items[2], id: 'e2' }]
    expect(thread.opened()).toBe('d2')
    expect(thread.isMarkedUnread).toBe(false)
    expect(thread.opened()).toBeNull()
  })

  it('keeps a mark across visits (the offline copy)', () => {
    const thread = new TestThread(context(), 'forge')
    thread.items = [reply('Done', 200)]
    thread.markUnread(thread.items[0])
    const again = new TestThread(context(), 'forge', thread.cacheEntry())
    again.items = [reply('Done', 200)]
    expect(again.isMarkedUnread).toBe(true)
    expect(again.opened()).toBe('Done')
  })

  it('leaves a marked chat marked when you come back to it', () => {
    let reads = 0
    const thread = new TestThread(context({ wasRead: () => reads++ }), 'forge')
    thread.isVisible = true
    thread.markUnread(null)
    thread.isVisible = false
    thread.isVisible = true
    expect(thread.isMarkedUnread).toBe(true)
    expect(reads).toBe(1)
  })
})
