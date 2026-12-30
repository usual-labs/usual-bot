/**
 * Steering, stopping, approvals, questions, secrets and undo, through the real link and canonical channel.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Content } from '@/model/chat/transcriptItem'
import { eventFrame, type ScriptedGateway, until } from './gateway'
import { openChat } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

const contents = (items: readonly { content: Content }[]) => items.map((item) => item.content)

const history = [
  { role: 'user', text: 'First', row_id: 1 },
  { role: 'assistant', text: 'One', row_id: 2 },
  { role: 'user', text: 'Second', row_id: 3 },
  { role: 'assistant', text: 'Two', row_id: 4 }
]

function snapshot(fields: Record<string, unknown> = {}) {
  return {
    session_id: 'local-chat',
    running: false,
    execution_generation: 3,
    revision: 5,
    subscription_id: 'sub-1',
    replay_epoch: 'e1',
    last_sequence: 0,
    display_messages: [],
    ...fields
  }
}

async function open(fields: Record<string, unknown> = {}) {
  const opened = await openChat(snapshot(fields))
  gateways.push(opened.gateway)
  return opened
}

const approval = {
  kind: 'approval',
  prompt_id: 'p1',
  execution_generation: 3,
  command: 'git push -u origin main',
  description: 'Push to a remote',
  choices: ['once', 'session', 'always', 'deny']
}

/** Shaped like the clarify prompts a real gateway sent: one question, two choices. */
const clarify = { kind: 'clarify', prompt_id: 'q1', execution_generation: 3, question: 'Delete the test folder now?', choices: ['Yes', 'No'], multi_select: false }

describe('a chat on the canonical gateway', () => {
  it('shows approvals still waiting when it opens, and answers them', async () => {
    const { thread, gateway } = await open({ running: true, prompts: [approval] })
    const waiting = thread.approvals[0]
    expect(waiting.command).toBe('git push -u origin main')
    expect(waiting.choices).toEqual(['once', 'session', 'always', 'deny'])
    expect(thread.activity).toBe('needsYou')

    thread.answerApproval(waiting, 'once')
    const params = await gateway.answer(1, 'approval.respond', { status: 'resolved' })
    expect(params).toEqual({ session_id: 'local-chat', execution_generation: 3, prompt_id: 'p1', choice: 'once', profile: 'scout' })
    expect(thread.approvals).toEqual([])
    // The answer folds into the turn's approvals line, not a notice of its own.
    expect(thread.state.items[thread.state.items.length - 1].content).toEqual({ kind: 'approvals', answers: [{ command: 'git push -u origin main', choice: 'once', subject: 'command' }] })
    expect(thread.activity).toBe('working')
  })

  it('takes away an approval answered elsewhere, without a notice', async () => {
    const { thread, gateway } = await open({ running: true, prompts: [approval] })
    gateway.deliver(eventFrame('approval.settled', { prompt_id: 'p1', execution_generation: 3 }))
    await until(() => thread.approvals.length === 0, 'the approval to go')
    expect(contents(thread.state.items)).toEqual([])
  })

  it('says an approval nobody answered in time didn’t run', async () => {
    const { thread } = await open({ running: true, prompts: [approval] })
    thread.apply({ type: 'request.cancel', session_id: 'local-chat', payload: { id: 'p1', method: 'approval', reason: 'timeout' } })
    expect(thread.approvals).toEqual([])
    expect(thread.state.items[thread.state.items.length - 1].content).toEqual({ kind: 'notice', text: 'Nobody answered in time, so “git push -u origin main” didn’t run.' })
  })

  it('steers the running reply with a message sent while the Bot works', async () => {
    const { thread, gateway } = await open({ running: true })
    thread.send('Use the staging branch instead')
    const params = await gateway.answer(1, 'session.steer', { status: 'accepted', delivered: true })
    expect(params).toEqual({ session_id: 'local-chat', text: 'Use the staging branch instead', execution_generation: 3, profile: 'scout' })
    expect(contents(thread.state.items)).toEqual([{ kind: 'user', text: 'Use the staging branch instead' }])
    expect(thread.state.isRunning).toBe(true)
  })

  it('sends a steer that missed the reply as the next message', async () => {
    const { thread, gateway } = await open({ running: true })
    thread.send('One more thing')
    await gateway.answer(1, 'session.steer', undefined, { code: 4001, message: 'stale_generation', data: { reason: 'stale_generation' } })
    const params = await gateway.answer(2, 'prompt.submit', { status: 'queued' })
    expect(params.text).toBe('One more thing')
    expect(thread.state.isRunning).toBe(true)
  })

  it('says so when the gateway can’t confirm a steer, instead of sending it twice', async () => {
    const { thread, gateway } = await open({ running: true })
    thread.send('Also cats')
    await gateway.answer(1, 'session.steer', { status: 'rejected', text: 'Also cats', execution_generation: 3 })
    await until(() => thread.state.items.some((item) => item.content.kind === 'notice'), 'the notice')
    expect(thread.state.items[thread.state.items.length - 1].content).toEqual({
      kind: 'notice',
      text: 'The Bot may have missed your message. If its reply ignores it, send it again.'
    })
    expect(gateway.sent).toHaveLength(2)
  })

  it('stops the running reply on its execution generation', async () => {
    const { thread, gateway } = await open({ running: true })
    thread.stop()
    const params = await gateway.answer(1, 'session.interrupt', { running: true })
    expect(params).toEqual({ session_id: 'local-chat', execution_generation: 3, profile: 'scout' })
    gateway.deliver(eventFrame('message.complete', { status: 'interrupted', text: '' }))
    await until(() => !thread.state.isRunning, 'the reply to stop')
  })

  it('answers a question from the chat', async () => {
    const { thread, gateway } = await open({ running: true, prompts: [clarify] })
    const prompt = thread.questions[0]
    expect(prompt.questions.map((question) => question.choices)).toEqual([['Yes', 'No']])
    expect(thread.activity).toBe('needsYou')

    thread.answerQuestion(prompt, { q1: ['Yes'] })
    const params = await gateway.answer(1, 'clarify.respond', { status: 'resolved' })
    expect(params).toEqual({ session_id: 'local-chat', execution_generation: 3, prompt_id: 'q1', answer: 'Yes', profile: 'scout' })
    expect(thread.questions).toEqual([])
    expect(thread.state.items[thread.state.items.length - 1].content).toEqual({ kind: 'user', text: 'Yes' })
  })

  it('answers the question with a message typed in the box, not a steer', async () => {
    const { thread, gateway } = await open({ running: true, prompts: [clarify] })
    expect(thread.questionTheBoxAnswers?.id).toBe('q1')
    thread.send('Not yet, keep it until Friday')
    const params = await gateway.answer(1, 'clarify.respond', {})
    expect(params.answer).toBe('Not yet, keep it until Friday')
    expect(thread.questions).toEqual([])
    expect(thread.questionTheBoxAnswers).toBeNull()
  })

  it('steers when the question takes more than one answer', async () => {
    const { thread, gateway } = await open({ running: true, prompts: [{ ...clarify, multi_select: true }] })
    expect(thread.questionTheBoxAnswers).toBeNull()
    thread.send('Use the staging branch instead')
    await gateway.answer(1, 'session.steer', { status: 'accepted' })
    expect(thread.questions).toHaveLength(1)
  })

  it('skips a question with an empty answer', async () => {
    const { thread, gateway } = await open({ running: true, prompts: [clarify] })
    thread.skipQuestion(thread.questions[0])
    expect((await gateway.answer(1, 'clarify.respond', {})).answer).toBe('')
    expect(thread.questions).toEqual([])
  })

  it('answers a secret through its own request, and only there', async () => {
    const { thread, gateway } = await open({ running: true })
    gateway.deliver({ jsonrpc: '2.0', id: 'srq-1', method: 'secret', params: { session_id: 'local-chat', env_var: 'TENOR_API_KEY', prompt: 'Key?' } })
    gateway.deliver({ jsonrpc: '2.0', id: 'srq-2', method: 'sudo', params: { session_id: 'local-chat', command: 'sudo ls' } })
    await until(() => thread.secrets.length === 2, 'both secrets')
    expect(thread.activity).toBe('needsYou')
    // Spaces in an answer are kept.
    thread.answerSecret(thread.secrets[0], ' s3cret ')
    await until(() => gateway.sent.length === 2, 'the answer')
    expect(gateway.sent[1]).toEqual({ jsonrpc: '2.0', id: 'srq-1', result: { value: ' s3cret ' } })
    expect(thread.secrets).toHaveLength(1)
    expect(JSON.stringify(thread.state.items)).not.toContain('s3cret')
  })

  it('leaves unanswered a secret for a chat this browser doesn’t have open', async () => {
    const { thread, gateway } = await open({ running: true })
    gateway.deliver({ jsonrpc: '2.0', id: 'srq-1', method: 'secret', params: { session_id: 'elsewhere', env_var: 'KEY', prompt: 'Key?' } })
    gateway.deliver({ jsonrpc: '2.0', id: 'srq-5', method: 'sudo', params: { session_id: 'local-chat', command: 'sudo ls' } })
    await until(() => thread.secrets.length === 1, 'the sudo prompt')
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(gateway.sent.filter((frame) => frame.id === 'srq-1')).toEqual([])
  })
})

describe('undo and edit on the canonical gateway', () => {
  it('takes back the last exchange and reloads the gateway’s copy', async () => {
    const { thread, gateway } = await open({ display_messages: history })
    expect(thread.lastSent?.content).toEqual({ kind: 'user', text: 'Second' })
    const undone = thread.undo()
    await gateway.answer(1, 'session.history', { messages: history })
    const rewind = await gateway.answer(2, 'session.mutate', { revision: 6, execution_generation: 3, rewound_count: 2 })
    expect(rewind.payload).toEqual({ target_message_id: 3 })
    await gateway.answer(3, 'session.history', { messages: history.slice(0, 2) })
    expect(await undone).toBe(true)
    expect(contents(thread.state.items)).toEqual([
      { kind: 'user', text: 'First' },
      { kind: 'assistant', text: 'One' }
    ])
  })

  it('falls back to its own copy when the gateway’s can’t be read', async () => {
    const { thread, gateway } = await open({ display_messages: history })
    const undone = thread.undo()
    await gateway.answer(1, 'session.history', { messages: history })
    await gateway.answer(2, 'session.mutate', { revision: 6, rewound_count: 2 })
    await gateway.answer(3, 'session.history', undefined, { code: 5000, message: 'busy' })
    expect(await undone).toBe(true)
    expect(contents(thread.state.items)).toEqual([
      { kind: 'user', text: 'First' },
      { kind: 'assistant', text: 'One' }
    ])
  })

  it('says why an undo was refused and keeps the messages', async () => {
    const { thread, gateway } = await open({ display_messages: history })
    const undone = thread.undo()
    await gateway.answer(1, 'session.history', { messages: history })
    await gateway.answer(2, 'session.mutate', undefined, { code: 4009, message: 'a reply is running' })
    expect(await undone).toBe(false)
    expect(thread.state.items).toHaveLength(5)
    const last = thread.state.items[4].content
    expect(last.kind === 'notice' && last.text.startsWith('Couldn’t undo: ')).toBe(true)
  })

  it('edits the last message by undoing it, then sending the new text', async () => {
    const { thread, gateway } = await open({ display_messages: history })
    const edited = thread.editMessage(thread.lastSent!, 'Second, but shorter')
    await gateway.answer(1, 'session.history', { messages: history })
    await gateway.answer(2, 'session.mutate', { revision: 6, rewound_count: 2 })
    await gateway.answer(3, 'session.history', { messages: history.slice(0, 2) })
    await edited
    const submit = await gateway.answer(4, 'prompt.submit', { status: 'queued' })
    expect(submit.text).toBe('Second, but shorter')
    expect(contents(thread.state.items)).toEqual([
      { kind: 'user', text: 'First' },
      { kind: 'assistant', text: 'One' },
      { kind: 'user', text: 'Second, but shorter' }
    ])
  })

  it('cuts the chat at an earlier message’s row, then sends', async () => {
    const { thread, gateway } = await open({ display_messages: history })
    const first = thread.state.items[0]
    const edited = thread.editMessage(first, 'First, again')
    const rewind = await gateway.answer(1, 'session.mutate', { revision: 6, rewound_count: 4 })
    expect(rewind.payload).toEqual({ target_message_id: 1 })
    const submit = await gateway.answer(2, 'prompt.submit', { status: 'queued' })
    expect(submit.text).toBe('First, again')
    await edited
    expect(contents(thread.state.items)).toEqual([{ kind: 'user', text: 'First, again' }])
  })

  it('gives the text back when an edit fails', async () => {
    const { thread, gateway } = await open({ display_messages: history })
    const edited = thread.editMessage(thread.lastSent!, 'Second, but shorter')
    await gateway.answer(1, 'session.history', { messages: history })
    await gateway.answer(2, 'session.mutate', undefined, { code: 4009, message: 'a reply is running' })
    await edited
    expect(thread.prefill).toBe('Second, but shorter')
    expect(thread.state.items.filter((item) => item.content.kind === 'user')).toHaveLength(2)
  })
})

describe('a notice Hermes means to leave by itself', () => {
  it('goes after its time, counted from when the chat is on screen', async () => {
    const { thread } = await open()
    thread.isVisible = false
    vi.useFakeTimers()
    try {
      thread.apply({ type: 'notification.show', session_id: 'local-chat', payload: { text: '✓ Credit access restored', kind: 'ttl', ttl_ms: 8000, key: 'credits.restored' } } as never)
      vi.advanceTimersByTime(20_000)
      expect(contents(thread.state.items)).toHaveLength(1)
      thread.isVisible = true
      vi.advanceTimersByTime(7000)
      expect(contents(thread.state.items)).toHaveLength(1)
      vi.advanceTimersByTime(1500)
      expect(contents(thread.state.items)).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
})
