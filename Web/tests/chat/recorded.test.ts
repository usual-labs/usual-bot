/**
 * Port of CanonicalGatewayTests.swift's, QueueTests.swift's and GoalTests.swift's recorded cases:
 * every canonical fixture (Packages/HermesKit/Tests/HermesKitTests/Fixtures/canonical-*.jsonl),
 * played through the real link, canonical channel and chat. The legacy-*.jsonl fixtures are the
 * dashboard socket's, which the web doesn't speak.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { goalStep } from '@/model/chat/gatewayTurn'
import { isSendingQueued } from '@/model/chat/queuedMessage'
import type { Content } from '@/model/chat/transcriptItem'
import { chatOn, Recording, ScriptedGateway, until } from './gateway'
import { play } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

async function connect(recording: Recording) {
  const gateway = new ScriptedGateway()
  gateways.push(gateway)
  await gateway.connect(recording.ready)
  return gateway
}

const contents = (items: readonly { content: Content }[]) => items.map((item) => item.content)

describe('the canonical gateway, as recorded', () => {
  it('makes a Bot Chat and streams a reply into it', async () => {
    const recording = new Recording('canonical-chat-turn')
    const gateway = await connect(recording)
    const { thread, heard } = chatOn(gateway)
    thread.open()
    expect(await gateway.answer(0, 'session.list', recording.result('session.list'))).toEqual({ profile: 'scout', title: 'Bot Chat', include_hidden: true })
    const created = await gateway.answer(1, 'session.create', recording.result('session.create'))
    // Titled as it's made, from Hermes's own terminal so its replies notify, and retried safely.
    expect(created.title).toBe('Bot Chat')
    expect(created.hidden).toBe(true)
    expect(created.source).toBe('tui')
    expect(created.request_id).toMatch(/.+/)
    const resumed = await gateway.answer(2, 'session.resume', recording.result('session.resume'))
    expect(resumed.display_projection).toBe(true)
    await until(() => thread.isAttached)
    expect(heard.opened).toHaveLength(1)

    const question = recording.params('prompt.submit').text as string
    thread.send(question)
    const submitted = await gateway.answer(3, 'prompt.submit', recording.result('prompt.submit'))
    expect(submitted.profile).toBe('scout')
    expect(submitted.submission_id).toMatch(/.+/)
    let pings = 0
    const stop = thread.streaming.subscribe(() => (pings += 1))
    for (const frame of recording.events('prompt.submit')) gateway.deliver(frame)
    await until(() => !thread.state.isRunning)
    stop()

    expect(contents(thread.state.items)).toEqual([
      { kind: 'user', text: question },
      { kind: 'assistant', text: `ECHO: ${question}` }
    ])
    expect(thread.usage?.input).toBe(10)
    // Each word reached the views through `streaming`, not a redraw of the chat.
    expect(pings).toBeGreaterThanOrEqual(3)
  })

  it('answers an approval asked as an event on the gateway', async () => {
    const recording = new Recording('canonical-approval')
    const gateway = await connect(recording)
    const { thread } = chatOn(gateway)
    thread.open('local-chat')
    await gateway.answer(0, 'session.resume', recording.result('session.resume'))
    await until(() => thread.isAttached)
    thread.send(recording.params('prompt.submit').text)
    await gateway.answer(1, 'prompt.submit', recording.result('prompt.submit'))

    const events = recording.events('prompt.submit')
    const asking = events.findIndex((frame) => frame.params?.type === 'approval.request')
    for (const frame of events.slice(0, asking + 1)) gateway.deliver(frame)
    await until(() => thread.approvals.length > 0, 'the approval')
    const approval = thread.approvals[0]
    expect(approval.command).toBe('rm -rf /tmp/usualbot-fixture-none')
    expect(thread.activity).toBe('needsYou')

    thread.answerApproval(approval, 'deny')
    await until(() => gateway.sent.length === 3, 'the answer')
    // Exactly what the gateway took when this was recorded: no reply-to-request frame.
    expect(gateway.sent[2].method).toBe('approval.respond')
    expect(gateway.sent[2].params).toEqual(recording.params('approval.respond'))
    await gateway.answer(2, 'approval.respond', recording.result('approval.respond'))

    for (const frame of events.slice(asking + 1)) gateway.deliver(frame)
    await until(() => !thread.state.isRunning)
    expect(thread.approvals).toEqual([])
    expect(contents(thread.state.items)).toContainEqual({ kind: 'approvals', answers: [{ command: 'rm -rf /tmp/usualbot-fixture-none', choice: 'deny', subject: 'command' }] })
    // Streamed after the tool, so it starts on a new paragraph.
    const last = thread.state.items[thread.state.items.length - 1].content
    expect(last.kind === 'assistant' && last.text.trim()).toBe('APPROVED_DONE')
  })

  // The reason for the canonical protocol: on it, a routine's result reaches the open Bot Chat.
  it('shows a routine result arriving in the open chat', async () => {
    const recording = new Recording('canonical-routine-delivery')
    const gateway = await connect(recording)
    const { thread } = chatOn(gateway)
    thread.open('local-chat')
    await gateway.answer(0, 'session.resume', recording.result('session.resume'))
    await until(() => thread.isAttached)
    const before = thread.state.items.length

    for (const frame of recording.events('session.resume')) gateway.deliver(frame)
    // Its words reach this app only as the stored prompt, once the turn is over.
    const history = await gateway.answer(1, 'session.history', recording.result('session.history'))
    expect(history.profile).toBe('scout')
    await until(() => thread.state.items.length === before + 2, 'the routine and its reply')

    const routine = thread.state.items[before].content
    expect(routine.kind).toBe('routine')
    if (routine.kind !== 'routine') return
    expect(routine.name).toBe('probe routine')
    expect(routine.output.endsWith('routine says hi')).toBe(true)
    const reply = thread.state.items[before + 1].content
    expect(reply.kind === 'assistant' && reply.text.startsWith('ECHO: [Cronjob')).toBe(true)
    expect(thread.state.isRunning).toBe(false)
  })

  it('queues messages on the gateway, which sends them by itself', async () => {
    const { thread, gateway } = await play('canonical-queue', (thread) => [
      { method: 'prompt.submit', act: () => thread.send('slow A') },
      { method: 'prompt.submit', act: () => thread.enqueue('slow B') },
      { method: 'prompt.submit', act: () => thread.enqueue('C') },
      {
        method: 'prompt.cancel',
        ready: () => thread.queue.map((item) => item.text).join() === 'slow B,C' && !thread.queue.some(isSendingQueued),
        act: () => {
          // Your own message isn't listed as queued, though the gateway lists it so.
          expect(contents(thread.state.items)).toEqual([{ kind: 'user', text: 'slow A' }])
          thread.removeQueued(thread.queue[1])
        },
        same: ['admission_id', 'execution_generation']
      }
    ])
    gateways.push(gateway)
    await until(() => !thread.state.isRunning && thread.state.items.length === 4, 'both replies')
    expect(contents(thread.state.items)).toEqual([
      { kind: 'user', text: 'slow A' },
      { kind: 'assistant', text: 'ECHO: slow A' },
      { kind: 'user', text: 'slow B' },
      { kind: 'assistant', text: 'ECHO: slow B' }
    ])
    expect(thread.queue).toEqual([])
    // No `session.history` read: the queued message's text was already here when its turn began.
    expect(gateway.sent).toHaveLength(5)
  })

  it('holds what is queued when you stop, instead of starting it', async () => {
    const { thread, gateway } = await play('canonical-queue-stop', (thread) => [
      { method: 'prompt.submit', act: () => thread.send('slow H') },
      { method: 'prompt.submit', act: () => thread.enqueue('slow I') },
      { method: 'prompt.cancel', ready: () => thread.queue.length === 1 && !isSendingQueued(thread.queue[0]), act: () => thread.stop(), same: ['admission_id'] },
      // Sent by itself once the queued message is back.
      { method: 'session.interrupt', same: ['execution_generation'] }
    ])
    gateways.push(gateway)
    await until(() => !thread.state.isRunning)
    expect(thread.queue.map((item) => item.text)).toEqual(['slow I'])
    expect(thread.queue[0].isHeld).toBe(true)
    expect(thread.holdsQueue).toBe(true)
    expect(contents(thread.state.items)).not.toContainEqual({ kind: 'user', text: 'slow I' })
    // Kept across a reload.
    expect((thread.cacheEntry().heldMessages as Array<{ text: string }>).map((item) => item.text)).toEqual(['slow I'])

    // Resuming queues it again as a new message: the gateway knows the old ID as cancelled.
    const before = gateway.sent.map((frame) => frame.params?.submission_id).filter(Boolean)
    thread.resumeQueue()
    const resumed = await gateway.answer(5, 'prompt.submit', { admission_id: 'adm-new', status: 'queued' })
    expect(resumed.text).toBe('slow I')
    expect(before).not.toContain(resumed.submission_id)
    await until(() => thread.queue[0]?.isHeld === false && !isSendingQueued(thread.queue[0]), 'the queue to go out again')
  })

  it('sets a goal, carries it on, stops, continues and finishes it', async () => {
    const recording = new Recording('canonical-goal')
    let seenWorkingBetweenReplies = false
    let starts = 0
    const { thread, gateway } = await play(
      'canonical-goal',
      (thread) => {
        thread.commands = [{ name: '/goal', description: '', kind: 'command' }]
        return [
        { method: 'command.dispatch', ready: () => thread.goal === null, act: () => thread.send('/goal Write the weekly report'), same: ['name', 'arg'] },
        { method: 'prompt.submit', same: ['text'] },
        {
          method: 'session.control',
          // Into its second reply, the one Hermes started.
          ready: () => thread.goal?.turnsUsed === 1 && thread.state.isRunning && thread.state.draft.startsWith('Step'),
          act: () => {
            expect(thread.goalPhase).toBe('working')
            expect(thread.goal?.lastCheck).toBe('The summary section is still missing.')
            thread.stopGoal()
          },
          same: ['action']
        },
        { method: 'session.interrupt', same: ['execution_generation'] },
        {
          method: 'session.control',
          ready: () => thread.goalPhase === 'stopped' && !thread.state.isRunning,
          act: () => thread.continueGoal(),
          same: ['action']
        },
        { method: 'prompt.submit', same: ['text'] },
        {
          method: 'session.control',
          ready: () => thread.goalPhase === 'done' && !thread.state.isRunning,
          act: () => {
            expect(thread.goal?.lastCheck).toBe('The report has every section.')
            thread.clearGoal()
          },
          same: ['action']
        }
      ]
      },
      {
        // The control read is answered as the chat attaches; the steps start after it.
        start: (recorded) => recorded.entries.findIndex((entry) => entry.frame.result?.control !== undefined),
        setUp: (gateway) => (gateway.goalControl = (recording.result('session.control.read') as { control: unknown }).control),
        beforeEvent: async (frame, thread) => {
          // Hermes queues the goal's next reply before it ends the one it judged, so the goal never
          // looks idle in between: here, just before its second reply starts.
          if (frame.params?.type !== 'message.start') return
          starts += 1
          if (starts !== 2) return
          await until(() => !thread.state.isRunning && thread.goal?.turnsUsed === 1, 'the first reply to end')
          seenWorkingBetweenReplies = thread.goalPhase === 'working' && thread.activity === 'working'
        }
      }
    )
    gateways.push(gateway)
    expect(seenWorkingBetweenReplies).toBe(true)
    await until(() => thread.goal === null, 'the goal to clear')
    expect(thread.goalPhase).toBeNull()
    expect(contents(thread.state.items)).toEqual([
      { kind: 'user', text: '/goal Write the weekly report' },
      { kind: 'assistant', text: "Step done for: 'Write the weekly report'. More to do." },
      // Hermes's own turn: a line where your message would be, not its prompt.
      { kind: 'notice', text: goalStep },
      // What it had said when it was stopped.
      { kind: 'assistant', text: 'Step done ' },
      { kind: 'notice', text: 'You stopped the goal' },
      { kind: 'notice', text: 'Stopped' },
      { kind: 'notice', text: goalStep },
      { kind: 'assistant', text: "Step done for: '[Continuing toward your standing goal]\\nGoal: Write the weekly report\\n\\n'. More to do." }
    ])
  })
})
