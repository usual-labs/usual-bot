/**
 * Port of BranchesTests.swift: the git checkouts a chat and its helpers work in (Hermes 1.0's
 * `session.worktrees`), read on attach and when helpers start or finish, and none on Hermes 0.23.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { branchWorkers, parseBranches, repoName } from '@/model/chat/threadBranches'
import { type Frame, type ScriptedGateway, until } from './gateway'
import { openChat } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

const idle = { session_id: 'local-chat', running: false, display_messages: [], pending: [] }
const repo = '/home/hermes/code/docs-site'
const rows = [
  { path: repo + '/', branch: 'feat/search-index', repo },
  { path: repo + '/.worktrees/fallback', branch: 'test/fallback', repo, subagent_id: 'sa-1', goal: 'Write the fallback test' },
  // The same folder again for another lane: it shows once, with both.
  { path: repo, subagent_id: 'sa-2', goal: '  ' }
]

function event(type: string, seq: number): Frame {
  return { jsonrpc: '2.0', method: 'event', params: { type, session_id: 'local-chat', replay_epoch: 's1', seq, payload: {} } }
}

describe('branches', () => {
  it('shows each folder once, with everyone who worked there', () => {
    const branches = parseBranches(rows)
    expect(branches.map((branch) => [branch.path, branch.branch])).toEqual([
      [repo, 'feat/search-index'],
      [repo + '/.worktrees/fallback', 'test/fallback']
    ])
    expect(branchWorkers(branches[0])).toBe('This chat, A helper')
    expect(branchWorkers(branches[1])).toBe('Write the fallback test')
    expect(repoName(branches[1])).toBe('docs-site')
    expect(parseBranches(null)).toEqual([])
  })

  it('reads them when the chat attaches, and again when a helper starts', async () => {
    const opened = await openChat(idle)
    gateways.push(opened.gateway)
    const { thread, gateway } = opened
    const params = await gateway.answer(1, 'session.worktrees', { worktrees: rows.slice(0, 1) })
    expect(params).toEqual({ session_id: 'local-chat', profile: 'scout' })
    await until(() => thread.branches.length === 1, 'one branch')
    expect(thread.showsBranches).toBe(false)

    // A fan-out starts its helpers together: one read.
    gateway.deliver(event('subagent.start', 1))
    gateway.deliver(event('subagent.start', 2))
    await gateway.answer(2, 'session.worktrees', { worktrees: rows })
    await until(() => thread.showsBranches, 'two branches')
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(gateway.sent.filter((frame) => frame.method === 'session.worktrees')).toHaveLength(2)
  })

  it('stops asking a gateway without them until the chat attaches again', async () => {
    const opened = await openChat(idle)
    gateways.push(opened.gateway)
    const { thread, gateway } = opened
    await gateway.answer(1, 'session.worktrees', undefined, { code: -32601, message: 'unknown method: session.worktrees' })
    await until(() => thread.branchesUnsupported, 'the refusal')
    gateway.deliver(event('subagent.complete', 1))
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(gateway.sent.filter((frame) => frame.method === 'session.worktrees')).toHaveLength(1)
    expect(thread.branches).toEqual([])
  })
})
