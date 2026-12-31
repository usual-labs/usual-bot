/**
 * What a page a Bot wrote sends into the chat. A widget's shows nowhere, as the widget is the answer. An
 * artifact's is a line, on every device and whenever the chat is opened: it can be text somebody planted in
 * the page's data.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { pagePrompt } from '@/model/artifacts/pagePrompt'
import { lastExchange } from '@/model/chat/botTalk'
import { summarizeState } from '@/model/chat/summary'
import { ThreadState } from '@/model/chat/threadState'
import { type Content, parseHistory } from '@/model/chat/transcriptItem'
import { plainPreview } from '@/model/roster/profileRow'
import { type Frame, type ScriptedGateway, until } from './gateway'
import { openChat } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))
async function open(resume: unknown) {
  const opened = await openChat(resume)
  gateways.push(opened.gateway)
  return opened
}

const sent = pagePrompt({ id: 'launch-board', name: 'Launch board' }, 'What’s next?')
const line: Content = { kind: 'pagePrompt', name: 'Launch board', text: 'What’s next?' }
const widgets = 'Clear the old logs'
const you = (text: string): Content => ({ kind: 'user', text })
const bot = (text: string): Content => ({ kind: 'assistant', text })
const contents = (items: readonly { content: Content }[]) => items.map((item) => item.content)

/** The row Hermes stores of a `prompt.submit`. */
const row = ({ text, display_kind, submission_id }: Frame, row_id: number) => ({ role: 'user', text, row_id, display_metadata: { submission_id }, ...(display_kind && { display_kind }) })
/** The rows as Hermes lists them for showing, in every call it has for that: without the hidden ones (`_history_to_messages`). */
const listedRows = (...stored: Frame[]) => stored.filter((one) => one.display_kind !== 'hidden')

const idle = { session_id: 'local-chat', running: false, display_messages: [], pending: [] }
const replying = { ...idle, running: true, execution_generation: 4, display_messages: [{ role: 'user', text: 'Start' }], pending: [{ admission_id: 'adm-first', input_id: 'first', text: 'Start', status: 'started', controls: [] }] }

let seq = 100
const event = (type: string, payload: unknown = {}): Frame => ({ jsonrpc: '2.0', method: 'event', params: { type, session_id: 'local-chat', replay_epoch: 's1', seq: ++seq, payload } })
/** The gateway's list of what waits and runs: a hidden prompt has no controls and no kind there. */
const listed = (id: string, text: string, status: string, running = true) => event('session.info', { running, pending: [{ admission_id: `adm-${id}`, input_id: id, text, status, controls: [] }] })

describe('a page’s prompt, sent from here', () => {
  it('is a line at once, and still one when the chat is opened again', async () => {
    const { thread, gateway } = await open(idle)
    const ack = thread.sendFromWidget(sent)
    expect(contents(thread.state.items)).toEqual([line])
    expect([thread.state.isRunning, thread.state.turnStartIndex]).toEqual([true, 1])
    const submitted = await gateway.answer(1, 'prompt.submit', { status: 'started' })
    expect(submitted).toMatchObject({ text: sent, submission_id: expect.stringMatching(/^widget-/) })
    expect(await ack).toEqual({ ok: true })
    for (const frame of [event('message.start'), event('message.complete', { status: 'complete', text: 'The press list.' })]) gateway.deliver(frame)
    await until(() => !thread.state.isRunning, 'the reply')
    expect(contents(thread.state.items)).toEqual([line, bot('The press list.')])
    const again = await open({ ...idle, display_messages: listedRows(row(submitted, 1), { role: 'assistant', text: 'The press list.', row_id: 2 }) })
    expect(contents(again.thread.state.items)).toEqual([line, bot('The press list.')])
  })

  it('names the page as who wrote it, which keeps Hermes from joining it to a message of yours', async () => {
    const author = { id: 'artifact:launch-board', name: 'Launch board' }
    const now = await open(idle)
    void now.thread.sendFromWidget(sent)
    expect(await now.gateway.answer(1, 'prompt.submit', { status: 'started' })).toMatchObject({ turn_author: author })
    const later = await open(replying)
    void later.thread.sendFromWidget(sent)
    expect(await later.gateway.answer(1, 'prompt.submit', { status: 'queued', admission_id: 'adm-page' })).toMatchObject({ turn_author: author })
  })

  it('leaves the picture you’re about to send', async () => {
    const { thread, gateway } = await open(idle)
    const uploaded = gateway.link.request('image.attach_bytes', { session_id: 'local-chat', data: '' })
    await gateway.answer(1, 'image.attach_bytes', { attached: true, path: '/tmp/cat.png', mime: 'image/png' })
    await uploaded
    void thread.sendFromWidget(sent)
    expect(await gateway.answer(2, 'prompt.submit', { status: 'started' })).not.toHaveProperty('attachments')
  })

  it('is no line when the gateway refuses it', async () => {
    const { thread, gateway } = await open(idle)
    const ack = thread.sendFromWidget(sent)
    await gateway.answer(1, 'prompt.submit', undefined, { code: -32000, message: 'busy' })
    expect(await ack).toMatchObject({ ok: false, reason: 'refused' })
    expect([thread.state.items, thread.state.isRunning, thread.state.turnStartIndex]).toEqual([[], false, 0])
  })

  it('waits for the running reply, and is a line once its turn starts', async () => {
    const { thread, gateway } = await open(replying)
    const ack = thread.sendFromWidget(sent)
    const { submission_id: id } = await gateway.answer(1, 'prompt.submit', { status: 'queued', admission_id: 'adm-page' })
    expect(await ack).toEqual({ ok: true })
    expect(contents(thread.state.items)).toEqual([you('Start')])
    expect(thread.queue).toMatchObject([{ id, isFromWidget: true }])
    for (const frame of [event('message.complete', { status: 'complete', text: 'Done' }), event('message.start'), listed(id, sent, 'started')]) gateway.deliver(frame)
    await until(() => thread.queue.length === 0, 'the queue to empty')
    gateway.deliver(event('message.complete', { status: 'complete', text: 'The press list.' }))
    await until(() => !thread.state.isRunning, 'the reply')
    expect(contents(thread.state.items)).toEqual([you('Start'), bot('Done'), line, bot('The press list.')])
    // It's this device's own, so nothing is looked up for it.
    expect(gateway.sent).toHaveLength(2)
  })

  it('is never a line when you take it out of the queue', async () => {
    const { thread, gateway } = await open(replying)
    const ack = thread.sendFromWidget(sent)
    await gateway.answer(1, 'prompt.submit', { status: 'queued', admission_id: 'adm-page' })
    await ack
    thread.removeQueued(thread.queue[0])
    expect(await gateway.answer(2, 'prompt.cancel', { status: 'terminal', outcome: 'cancelled' })).toMatchObject({ admission_id: 'adm-page' })
    expect([thread.queue, contents(thread.state.items)]).toEqual([[], [you('Start')]])
  })
})

describe('a page’s prompt, on your other devices', () => {
  /** Sends `prompt` from another device: the row it becomes, and what the gateway then lists. */
  async function sentElsewhere(prompt: string, reply?: string) {
    const { thread, gateway } = await open(idle)
    void thread.sendFromWidget(prompt)
    const submitted = await gateway.answer(1, 'prompt.submit', { status: 'started' })
    return { messages: listedRows({ role: 'user', text: 'Before', row_id: 1 }, { role: 'assistant', text: 'Yes', row_id: 2 }, row(submitted, 5), ...(reply === undefined ? [] : [{ role: 'assistant', text: reply, row_id: 6 }])) }
  }
  const before = { ...idle, display_messages: [{ role: 'user', text: 'Before' }, { role: 'assistant', text: 'Yes' }] }
  const start = [you('Before'), bot('Yes')]

  it('is a line as its turn starts, then the stored row', async () => {
    const { thread, gateway } = await open(before)
    for (const frame of [event('message.start'), listed('widget-1', sent, 'started')]) gateway.deliver(frame)
    await until(() => thread.state.items.length === 3, 'the line')
    expect(contents(thread.state.items)).toEqual([...start, line])
    gateway.deliver(event('message.complete', { status: 'complete', text: 'The press list.' }))
    await gateway.answer(1, 'session.history', await sentElsewhere(sent, 'The press list.'))
    await until(() => thread.state.items[2].rowId === 5, 'the stored row')
    expect(contents(thread.state.items)).toEqual([...start, line, bot('The press list.')])
  })

  it('is a line even when only the stored row says so, with a reply or without', async () => {
    for (const reply of ['The press list.', undefined]) {
      const { thread, gateway } = await open(before)
      gateway.deliver(event('message.start'))
      gateway.deliver(event('message.complete', { status: 'complete', ...(reply === undefined ? {} : { text: reply }) }))
      await gateway.answer(1, 'session.history', await sentElsewhere(sent, reply))
      await until(() => thread.state.items.some(({ content }) => content.kind === 'pagePrompt'), 'the line')
      expect(contents(thread.state.items)).toEqual([...start, line, ...(reply === undefined ? [] : [bot(reply)])])
    }
  })

  it('never shows a widget’s, nor your message before it twice', async () => {
    for (const reply of ['Cleared.', undefined]) {
      const { thread, gateway } = await open(before)
      for (const frame of [event('message.start'), listed('widget-1', widgets, 'started')]) gateway.deliver(frame)
      await until(() => thread.lastSeq === seq, 'the queue’s row')
      expect(contents(thread.state.items)).toEqual(start)
      const history = await sentElsewhere(widgets, reply)
      gateway.deliver(event('message.complete', { status: 'complete', ...(reply === undefined ? {} : { text: reply }) }))
      await until(() => !thread.state.isRunning, 'the reply')
      await new Promise((resolve) => setTimeout(resolve, 20))
      if (gateway.sent.length > 1) await gateway.answer(1, 'session.history', history)
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(contents(thread.state.items)).toEqual([...start, ...(reply === undefined ? [] : [bot(reply)])])
    }
  })
})

describe('a widget’s prompt', () => {
  it('shows nowhere, sent, refused or queued', async () => {
    const { thread, gateway } = await open(idle)
    const refused = thread.sendFromWidget(widgets)
    expect([thread.state.items, thread.state.isRunning]).toEqual([[], true])
    await gateway.answer(1, 'prompt.submit', undefined, { code: -32000, message: 'busy' })
    expect(await refused).toMatchObject({ ok: false, reason: 'refused' })
    expect(thread.state.isRunning).toBe(false)
    const went = thread.sendFromWidget(widgets)
    expect(await gateway.answer(2, 'prompt.submit', { status: 'started' })).toMatchObject({ text: widgets, display_kind: 'hidden' })
    expect(await went).toEqual({ ok: true })
    const waits = thread.sendFromWidget(`${widgets} again`)
    const { submission_id: id } = await gateway.answer(3, 'prompt.submit', { status: 'queued', admission_id: 'adm-w' })
    await waits
    for (const frame of [event('message.complete', { status: 'complete' }), event('message.start'), listed(id, `${widgets} again`, 'started')]) gateway.deliver(frame)
    await until(() => thread.queue.length === 0, 'the queue to empty')
    expect([thread.state.items, thread.state.isRunning]).toEqual([[], true])
    expect(thread.state.hiddenPrompts).toEqual([widgets, widgets, `${widgets} again`])
  })
})

describe('in the chat it’s part of', () => {
  const history = (...messages: Array<Record<string, unknown>>) => ThreadState.fromHistory(parseHistory(messages), false)
  const page = (more: Record<string, unknown> = {}) => ({ role: 'user', text: sent, ...more })

  it('is one line when Hermes joined two that waited together', () => {
    const joined = [sent, pagePrompt({ id: 'launch-board', name: 'Launch board' }, 'Who has it?')].join('\n\n')
    expect(contents(history(page({ text: joined })).items)).toEqual([{ ...line, text: 'What’s next?\n\nWho has it?' }])
  })

  it('is what the chat list says until the Bot answers, from the chat and from the gateway alike', () => {
    const waiting = history({ role: 'user', text: 'Hi' }, { role: 'assistant', text: 'Hello' }, page({ timestamp: 1_800_000_000 }))
    expect(summarizeState(waiting, false).line).toEqual({ text: 'From Launch board', date: 1_800_000_000_000 })
    expect(plainPreview(`${sent.split(/\s+/).join(' ').slice(0, 80)}...`)).toBe('From Launch board')
  })

  it('starts a turn of its own, not one for the Bot that wrote before it', () => {
    const items = history({ role: 'user', text: 'Message from 🤖 Scout (@scout): Hi', display_kind: 'internal_notification' }, { role: 'assistant', text: 'Hi' }, page(), { role: 'assistant', text: 'Next is the press list.' }).items
    expect(lastExchange(items.slice(0, 2))).not.toBeNull()
    expect(lastExchange(items)).toBeNull()
  })

  it('takes no reaction for your message before it', () => {
    const state = history({ role: 'assistant', text: 'Hi', row_id: 7 })
    state.sendLocally('A')
    state.append(line)
    state.apply({ type: 'message.reaction', session_id: 's', payload: { row_id: 9, role: 'user', reactions: [{ emoji: '👍', author: 'agent' }] } } as never)
    expect(state.items.map(({ rowId, reactions }) => [rowId, reactions.length])).toEqual([[7, 0], [null, 0], [null, 0]])
  })

  it('counts among what an edit takes back, and its reply isn’t one to your message', async () => {
    const { thread } = await open({ ...idle, display_messages: [{ role: 'user', text: 'Make a board.' }, { role: 'assistant', text: 'Here.' }, page(), { role: 'assistant', text: 'The press list.' }] })
    expect(contents(thread.state.items)).toHaveLength(4)
    expect(thread.rewindCost(thread.state.items[0])).toEqual({ messages: 3, fromHermes: 0, steps: 0, reachesBack: true })
    expect(thread.retryReply).toBeNull()
  })
})
