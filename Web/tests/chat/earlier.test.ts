/**
 * Messages older than the ones a chat opens with (src/model/chat/threadEarlier.ts): Hermes attaches a
 * chat it holds in memory without the messages it has summed up, and has them a page at a time.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { afterEach, describe, expect, it } from 'vitest'
import type { ChatThread } from '@/model/chat/ChatThread'
import { rewindRefusal } from '@/model/chat/threadEdit'
import { itemText } from '@/model/chat/transcriptItem'
import type { Frame, ScriptedGateway } from './gateway'
import { until } from './gateway'
import { openChat } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

const row = (n: number): Frame => ({ role: n % 2 === 0 ? 'user' : 'assistant', text: `Message ${n}`, timestamp: 1_000 + n * 60, row_id: 5_000 + n })
const said = (from: number, until: number) => Array.from({ length: until - from }, (_, index) => row(from + index))
const names = (from: number, until: number) => said(from, until).map((each) => each.text)
const words = (thread: ChatThread) => thread.state.all.map((item) => itemText(item.content))

/** Pages `stored` as Hermes does: newest first, or the first ones. */
function pages(stored: () => Frame[]) {
  return ({ order, limit, cursor }: Frame) => {
    const all = stored().map((each) => ({ row_kind: 'message', ...each }))
    if (order === 'oldest') return { session_id: 'local-chat', rows: all.slice(0, limit), next_cursor: String(limit), reset: true }
    const end = cursor === undefined ? all.length : Number(cursor)
    const start = Math.max(end - limit, 0)
    return { session_id: 'local-chat', rows: all.slice(start, end), next_cursor: start === 0 ? null : String(start), reset: cursor === undefined }
  }
}

/** A chat with 1,000 messages, of which it opens with the last `held`. */
async function longChat(held: number, stored = said(0, 1_000), opensWith = stored.slice(-held)) {
  const opened = await openChat({ session_id: 'local-chat', messages: opensWith, running: false, replay_epoch: 's1', last_sequence: 0 }, (gateway) => {
    gateways.push(gateway)
    gateway.transcript = pages(() => stored)
  })
  return { ...opened, stored }
}

describe('a chat that goes back further than what it opened with', () => {
  it('knows, from one read of its first message', async () => {
    const { thread, gateway } = await longChat(40)
    expect(thread.hasEarlier).toBeNull()
    await Promise.all([thread.checkEarlier(), thread.checkEarlier()])
    await thread.checkEarlier()
    expect(thread.hasEarlier).toBe(true)
    expect(thread.holdsWholeChat).toBe(false)
    expect(gateway.transcriptReads).toEqual([{ profile: 'scout', session_id: 'local-chat', order: 'oldest', limit: 5 }])
  })

  it('knows when what it opened with is all there is', async () => {
    const { thread } = await longChat(1_000)
    await thread.checkEarlier()
    expect(thread.hasEarlier).toBe(false)
    expect(thread.holdsWholeChat).toBe(true)
    expect(await thread.loadEarlier()).toEqual([])
  })

  it('stays as it was on a Hermes without the call', async () => {
    const { thread, gateway } = await longChat(40)
    gateway.transcript = null
    await thread.checkEarlier()
    expect(thread.hasEarlier).toBe(false)
    expect(words(thread)).toEqual(names(960, 1_000))
  })

  it('gets the rest a page at a time, each message once and in order', async () => {
    const { thread } = await longChat(40)
    await thread.checkEarlier()
    const added = await thread.loadEarlier()
    expect(added).toHaveLength(260)
    expect(words(thread)).toEqual(names(700, 1_000))
    // Whoever asks while a page is on its way gets that one.
    await Promise.all([thread.loadEarlier(), thread.loadEarlier()])
    expect(words(thread)).toEqual(names(400, 1_000))
    await thread.loadEarlier()
    expect(thread.hasEarlier).toBe(true)
    await thread.loadEarlier()
    expect(words(thread)).toEqual(names(0, 1_000))
    expect(thread.hasEarlier).toBe(false)
    expect(thread.holdsWholeChat).toBe(true)
    // IDs rise down the chat, and none is one a view keeps for itself.
    const ids = thread.state.all.map((item) => item.id)
    expect(ids).toEqual([...new Set(ids)].sort((a, b) => a - b))
    expect(ids).not.toContain(-1)
  })

  it('skips what was said since it opened, and rows for the session picker', async () => {
    const stored = [...said(0, 300), { role: 'system', text: 'A summary', row_kind: 'compaction', timestamp: 15_000 }, ...said(300, 340)]
    const { thread } = await longChat(0, stored, said(300, 340))
    await thread.checkEarlier()
    thread.apply({ type: 'message.complete', session_id: 'local-chat', payload: { status: 'complete', text: 'Said since' } } as GatewayEvent)
    stored.push({ role: 'assistant', text: 'Said since', timestamp: 90_000, row_id: 9_000 })
    await thread.loadEarlier()
    await thread.loadEarlier()
    expect(words(thread)).toEqual([...names(0, 340), 'Said since'])
  })

  it('tells what it holds by its time when Hermes has given it another row since', async () => {
    const stored = [...said(0, 900), ...said(900, 1_000).map((each) => ({ ...each, row_id: (each.row_id as number) + 7_000 }))]
    const { thread } = await longChat(0, stored, said(960, 1_000))
    await thread.checkEarlier()
    await thread.loadEarlier()
    expect(words(thread)).toEqual(names(700, 1_000))
  })

  it('shows once a message Hermes lists further up than the chat it attached has it', async () => {
    // One a compaction carried over: it's after others in the chat, and in its old place in the pages.
    const moved = row(955)
    const { thread } = await longChat(0, said(0, 1_000), [...said(960, 970), moved, ...said(970, 1_000)])
    await thread.checkEarlier()
    await thread.loadEarlier()
    expect(words(thread).filter((text) => text === 'Message 955')).toHaveLength(1)
    expect(words(thread)).toHaveLength(300)
  })

  it('reads on past pages of tool calls until there’s something said', async () => {
    const calls = Array.from({ length: 700 }, (_, n) => ({ role: 'tool', name: 'terminal', context: 'ls', tool_call_id: `call-${n}`, timestamp: 500_000 + n }))
    const { thread, gateway } = await longChat(0, [...said(0, 100), ...calls, ...said(10_000, 10_020)], said(10_000, 10_020))
    await thread.checkEarlier()
    const added = await thread.loadEarlier()
    expect(added.filter((item) => item.content.kind !== 'activity')).toHaveLength(100)
    // The check, then three pages.
    expect(gateway.transcriptReads).toHaveLength(4)
  })

  it('says when it couldn’t, keeps what it has, and goes on from there', async () => {
    const { thread, gateway, stored } = await longChat(40)
    await thread.checkEarlier()
    await thread.loadEarlier()
    gateway.transcript = null
    expect(await thread.loadEarlier()).toEqual([])
    expect(thread.earlierFailed).toBe(true)
    expect(thread.isLoadingEarlier).toBe(false)
    expect(words(thread)).toEqual(names(700, 1_000))
    gateway.transcript = pages(() => stored)
    await thread.loadEarlier()
    expect(thread.earlierFailed).toBe(false)
    expect(words(thread)).toEqual(names(400, 1_000))
  })

  it('gives up on a gateway that never gets further back', async () => {
    const { thread, gateway } = await longChat(40)
    await thread.checkEarlier()
    gateway.transcript = () => ({ session_id: 'local-chat', rows: said(990, 1_000), next_cursor: 'here', reset: false })
    expect(await thread.loadEarlier()).toEqual([])
    expect(thread.earlierFailed).toBe(true)
    expect(gateway.transcriptReads).toHaveLength(3)
  })

  it('starts over with another copy of the chat', async () => {
    const { thread } = await longChat(40)
    await thread.checkEarlier()
    const late = thread.loadEarlier()
    thread.replaceTranscript([{ role: 'user', text: 'Message 998', timestamp: 1_000 + 998 * 60, rowId: 5_998, reactions: [] }])
    expect(await late).toEqual([])
    expect(words(thread)).toEqual(['Message 998'])
    expect(thread.hasEarlier).toBeNull()
    await thread.checkEarlier()
    await thread.loadEarlier()
    expect(words(thread)).toEqual(names(700, 999))
  })

  it('goes back from the newest messages of a chat too long to attach with', async () => {
    const stored = said(0, 1_000)
    const { ScriptedGateway, chatOn } = await import('./gateway')
    const { readyFrame } = await import('./play')
    const gateway = new ScriptedGateway()
    gateways.push(gateway)
    gateway.transcript = pages(() => stored)
    await gateway.connect(readyFrame)
    const { thread } = chatOn(gateway)
    thread.open('local-chat')
    await gateway.answer(0, 'session.resume', undefined, { code: 4130, message: 'too long' })
    await gateway.answer(1, 'session.resume', { session_id: 'local-chat', messages_omitted: true, running: false, replay_epoch: 's1', last_sequence: 0 })
    await until(() => thread.isAttached, 'the chat to attach')
    expect(words(thread)).toEqual(names(800, 1_000))
    expect(thread.banner).toBeNull()
    expect(thread.hasEarlier).toBe(true)
    while (thread.hasEarlier) await thread.loadEarlier()
    expect(words(thread)).toEqual(names(0, 1_000))
    expect(thread.holdsWholeChat).toBe(true)
  })

  it('finds one far back, and stops where it would have been', async () => {
    const { thread, gateway } = await longChat(40)
    const find = (text: string) => (items: ReadonlyArray<{ id: number; content: Parameters<typeof itemText>[0] }>) => items.find((item) => itemText(item.content) === text)?.id ?? null
    const found = await thread.findEarlier(find('Message 610'), { since: (1_000 + 610 * 60) * 1_000 })
    expect(itemText(thread.state.all.find((item) => item.id === found)!.content)).toBe('Message 610')
    const reads = gateway.transcriptReads.length
    // Nothing older than it is worth reading for.
    expect(await thread.findEarlier(find('Gone'), { since: (1_000 + 450 * 60) * 1_000 })).toBeNull()
    expect(gateway.transcriptReads.length - reads).toBe(1)
    expect(await thread.findEarlier(find('Message 3'), { stopped: () => true })).toBeNull()
  })

  it('leaves what goes by the running chat alone', async () => {
    const { thread } = await longChat(40)
    await thread.checkEarlier()
    const turn = thread.state.turnStartIndex
    const sidebar = thread.sidebar
    await thread.loadEarlier()
    expect(thread.state.turnStartIndex).toBe(turn)
    expect(thread.sidebar).toBe(sidebar)
    expect(thread.cacheEntry().state).toMatchObject({ items: { length: 40 } })
    expect(thread.unreadCount).toBe(0)
    // One Hermes has summed up can't be gone back to.
    const older = thread.state.earlier.find((item) => item.content.kind === 'user')!
    expect(thread.rewindCost(older)).toBeNull()
    expect(rewindRefusal(new Error('compacted: row 3'))).toContain('summarised')
  })

  it('shows a reaction on an older message', async () => {
    const { thread } = await longChat(40)
    await thread.checkEarlier()
    await thread.loadEarlier()
    const older = thread.state.earlier.find((item) => itemText(item.content) === 'Message 800')!
    thread.state.setReactions([{ emoji: '👍', byAgent: false }], older.id)
    thread.apply({ type: 'message.reaction', session_id: 'local-chat', payload: { row_id: 5_801, role: 'assistant', reactions: [{ emoji: '🎉', author: 'agent' }] } } as GatewayEvent)
    const reactions = (text: string) => thread.state.all.find((item) => itemText(item.content) === text)?.reactions
    expect(reactions('Message 800')).toEqual([{ emoji: '👍', byAgent: false }])
    expect(reactions('Message 801')).toEqual([{ emoji: '🎉', byAgent: true }])
    expect(thread.state.items.every((item) => item.reactions.length === 0)).toBe(true)
  })
})
