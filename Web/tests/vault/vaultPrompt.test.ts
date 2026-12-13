/**
 * Port of VaultPromptTests.swift (`VaultPromptTests`, `VaultChatTests`): the Bot asking for a master
 * password, a login to save or a one-time code during a turn, on the canonical protocol. The
 * routing of requests with no chat is in tests/model/gateway.test.ts.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { parseVault, type VaultPrompt, vaultValue } from '@/model/chat/prompts'
import { chatOn, eventFrame, type Frame, ScriptedGateway, until } from '../chat/gateway'
import { readyFrame } from '../chat/play'

const request = (id: string, method: string, params: unknown): Frame => ({ jsonrpc: '2.0', id, method, params })

const unlockRequest = request('srq-u', 'vault.unlock_prompt', { session_id: 'local-chat', backend: 'bitwarden', display_name: 'Bitwarden' })
const saveRequest = request('srq-s', 'vault.save_login', { session_id: 'local-chat', origin: 'https://example.com', site: 'example.com' })
const codeRequest = request('srq-c', 'vault.code', { session_id: 'local-chat', site: 'example.com', hint: '' })

const prompt = (method: string, params: unknown) => parseVault({ id: 'srq', method, params } as never)

describe('vault prompts', () => {
  it('reads the three requests', () => {
    expect(prompt('vault.unlock_prompt', { session_id: 's', backend: 'op', display_name: '1Password' })?.prompt).toEqual({ kind: 'unlock', backend: 'op', displayName: '1Password' })
    expect(prompt('vault.unlock_prompt', { session_id: 's', backend: 'op' })?.prompt).toEqual({ kind: 'unlock', backend: 'op', displayName: 'op' })
    expect(prompt('vault.save_login', { session_id: 's', origin: 'https://a.example', site: '' })?.prompt).toEqual({ kind: 'saveLogin', origin: 'https://a.example', site: 'https://a.example' })
    expect(prompt('vault.code', { session_id: 's', site: 'a.example', hint: null })?.prompt).toEqual({ kind: 'code', site: 'a.example', hint: undefined })
    expect(prompt('vault.code', { session_id: 's' })?.prompt).toEqual({ kind: 'code', site: undefined, hint: undefined })
  })

  it('leaves everything else alone', () => {
    expect(prompt('vault.unlock_prompt', { session_id: 's' })).toBeNull()
    expect(prompt('vault.save_login', { session_id: 's', origin: '' })).toBeNull()
    expect(prompt('vault.code', { site: 'no session' })).toBeNull()
    expect(prompt('sudo', { session_id: 's' })).toBeNull()
    expect(prompt('secret', { session_id: 's', env_var: 'X' })).toBeNull()
  })

  it('sends logins as JSON, and nothing empty counts as an answer', () => {
    const save: VaultPrompt = { id: '1', sessionId: 's', prompt: { kind: 'saveLogin', origin: 'https://a', site: 'a' } }
    const json = vaultValue(save, ' pass word ', ' me@a ')
    expect(JSON.parse(json!)).toEqual({ identifier: 'me@a', password: ' pass word ' })
    expect(vaultValue(save, '', 'me')).toBeNull()
    expect(vaultValue(save, 'p', '  ')).toBeNull()

    const code: VaultPrompt = { id: '2', sessionId: 's', prompt: { kind: 'code' } }
    expect(vaultValue(code, ' 123 456\n')).toBe('123 456')
    expect(vaultValue(code, '  ')).toBeNull()
  })
})

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

/** A chat attached to `local-chat` with `openRequests` still waiting. */
async function open(openRequests: Frame[] = [], unencrypted = false) {
  const gateway = new ScriptedGateway()
  gateways.push(gateway)
  await gateway.connect(readyFrame)
  const { thread } = chatOn(gateway, 'scout', { isUnencrypted: () => unencrypted })
  thread.open('local-chat')
  await gateway.answer(0, 'session.resume', {
    session_id: 'local-chat',
    running: false,
    execution_generation: 3,
    revision: 5,
    subscription_id: 'sub-1',
    replay_epoch: 'e1',
    last_sequence: 0,
    display_messages: [],
    open_requests: openRequests
  })
  await until(() => thread.isAttached, 'the chat to attach')
  return { thread, gateway }
}

const lastNotice = (thread: { state: { items: readonly { content: unknown }[] } }) => thread.state.items.at(-1)?.content
/** Everything the chat keeps: its transcript as the offline copy stores it. */
const kept = (thread: { cacheEntry(): unknown }) => JSON.stringify(thread.cacheEntry())

describe('vault prompts in a chat', () => {
  it('shows prompts still waiting when the chat opens, and waits for you', async () => {
    const { thread } = await open([unlockRequest, saveRequest, codeRequest])
    expect(thread.vaultPrompts.map((item) => item.id)).toEqual(['srq-u', 'srq-s', 'srq-c'])
    expect(thread.activity).toBe('needsYou')
  })

  it('sends an unlock answer and keeps it out of the chat', async () => {
    const { thread, gateway } = await open([unlockRequest])
    expect(thread.answerVault(thread.vaultPrompts[0], 'master-test')).toBe(true)
    await until(() => gateway.sent.length === 2, 'the answer')
    expect(gateway.sent[1]).toEqual({ jsonrpc: '2.0', id: 'srq-u', result: { value: 'master-test' } })
    expect(thread.vaultPrompts).toEqual([])
    expect(lastNotice(thread)).toEqual({ kind: 'notice', text: 'You sent the master password for Bitwarden' })
    expect(kept(thread)).not.toContain('master-test')
  })

  it('sends a login as the JSON the gateway reads', async () => {
    const { thread, gateway } = await open([saveRequest])
    expect(thread.answerVault(thread.vaultPrompts[0], 'hunter2-test', 'me@example.com')).toBe(true)
    await until(() => gateway.sent.length === 2, 'the answer')
    expect(gateway.sent[1].id).toBe('srq-s')
    expect(JSON.parse(gateway.sent[1].result.value)).toEqual({ identifier: 'me@example.com', password: 'hunter2-test' })
    expect(kept(thread)).not.toContain('hunter2-test')
  })

  it('sends a code trimmed', async () => {
    const { thread, gateway } = await open([codeRequest])
    expect(thread.answerVault(thread.vaultPrompts[0], ' 123456 ')).toBe(true)
    await until(() => gateway.sent.length === 2, 'the answer')
    expect(gateway.sent[1].result).toEqual({ value: '123456' })
    expect(kept(thread)).not.toContain('123456')
  })

  it('keeps the prompt and sends nothing for an incomplete answer', async () => {
    const { thread, gateway } = await open([saveRequest])
    expect(thread.answerVault(thread.vaultPrompts[0], 'hunter2-test', ' ')).toBe(false)
    expect(thread.vaultPrompts).toHaveLength(1)
    // Nothing should be sent, so there's no event to wait for.
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(gateway.sent).toHaveLength(1)
  })

  it('answers a skip with an empty value', async () => {
    const { thread, gateway } = await open([codeRequest])
    thread.skipVault(thread.vaultPrompts[0])
    await until(() => gateway.sent.length === 2, 'the answer')
    expect(gateway.sent[1]).toEqual({ jsonrpc: '2.0', id: 'srq-c', result: { value: '' } })
    expect(thread.vaultPrompts).toEqual([])
    expect(lastNotice(thread)).toEqual({ kind: 'notice', text: 'You skipped the code' })
  })

  it('takes your say-so for each answer on an unencrypted address', async () => {
    const { thread, gateway } = await open([codeRequest], true)
    const waiting = thread.vaultPrompts[0]
    expect(thread.isLinkUnencrypted).toBe(true)
    expect(thread.answerVault(waiting, '123456')).toBe(false)
    expect(thread.vaultPrompts).toHaveLength(1)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(gateway.sent).toHaveLength(1)

    expect(thread.answerVault(waiting, '123456', null, true)).toBe(true)
    await until(() => gateway.sent.length === 2, 'the answer')
    expect(gateway.sent[1].result).toEqual({ value: '123456' })
  })

  it('takes a withdrawn prompt away quietly, unless it timed out', async () => {
    const { thread, gateway } = await open([unlockRequest, codeRequest])
    const items = thread.state.items.length
    gateway.deliver(eventFrame('request.cancel', { id: 'srq-u', method: 'vault.unlock_prompt', reason: 'interrupted' }))
    await until(() => thread.vaultPrompts.length === 1, 'the withdrawal')
    expect(thread.vaultPrompts.map((item) => item.id)).toEqual(['srq-c'])
    expect(thread.state.items).toHaveLength(items)

    gateway.deliver(eventFrame('request.cancel', { id: 'srq-c', method: 'vault.code', reason: 'timeout' }))
    await until(() => thread.vaultPrompts.length === 0, 'the timeout')
    expect(lastNotice(thread)).toEqual({ kind: 'notice', text: 'Nobody entered the code in time.' })
    // Nothing to answer once it's withdrawn.
    expect(gateway.sent).toHaveLength(1)
  })

  // Any answer settles it for every app, so the official app may still answer it.
  it('leaves a prompt it can’t read waiting', async () => {
    const unreadable = request('srq-bad', 'vault.unlock_prompt', { session_id: 'local-chat' })
    const { thread, gateway } = await open([unreadable, codeRequest])
    expect(thread.vaultPrompts.map((item) => item.id)).toEqual(['srq-c'])
    expect(thread.answerVault(thread.vaultPrompts[0], '123456')).toBe(true)
    await until(() => gateway.sent.some((frame) => frame.id === 'srq-c'), 'the answer')
    expect(gateway.sent.some((frame) => frame.id === 'srq-bad')).toBe(false)
  })

  it('drops its prompts when it goes offline', async () => {
    const { thread } = await open([codeRequest])
    thread.detach()
    expect(thread.vaultPrompts).toEqual([])
  })
})
