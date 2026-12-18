/**
 * Port of QueueTests.swift's, GoalTests.swift's and DemoTests.swift's demo cases: the demo's chats
 * and room show full conversations, and answer, queue and run a goal without a gateway.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeDemoGateway } from '@/demo'
import { goalStopReason, makeGoal } from '@/model/chat/goal'

const summary = { id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }

function work() {
  const model = makeDemoGateway(summary, Date.now(), new URLSearchParams())
  model.start()
  return model
}

describe('the demo’s chats', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('has a reply running, an approval, a question and secrets waiting', () => {
    const model = work()
    expect(model.thread('forge').approvals.map((item) => item.id)).toEqual(['demo-approval', 'demo-folder'])
    expect(model.thread('scribe').questions.map((item) => item.id)).toEqual(['demo-question'])
    expect(model.thread('ledger').secrets.length).toBeGreaterThanOrEqual(2)
    expect(model.thread('ops').state.isRunning).toBe(true)
    expect(model.thread('atlas').state.items.length).toBeGreaterThan(4)
  })

  it('answers a message with a scripted reply, and Stop ends it', async () => {
    const tutor = work().thread('tutor')
    const before = tutor.state.items.length
    tutor.send('What should I read next?')
    expect(tutor.state.isRunning).toBe(true)
    expect(tutor.state.items[before].content).toEqual({ kind: 'user', text: 'What should I read next?' })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(tutor.state.isRunning).toBe(false)
    // The reply, then its to-do list and helpers, kept as the Mac keeps them.
    expect(tutor.state.items.slice(before + 1).map((item) => item.content.kind)).toEqual(['activity', 'assistant', 'progress'])

    tutor.send('And after that?')
    await vi.advanceTimersByTimeAsync(500)
    tutor.stop()
    expect(tutor.state.isRunning).toBe(false)
    expect(tutor.state.items.some((item) => item.content.kind === 'notice')).toBe(true)
  })

  it('queues, sends now and holds on Stop', async () => {
    const ops = work().thread('ops')
    expect(ops.queue).toHaveLength(2)
    expect(ops.canQueue).toBe(true)
    // The second waits with a file, so it can't steer the reply.
    expect(ops.canSendNow(ops.queue[1])).toBe(false)
    ops.enqueue('And db-3 after that.')
    expect(ops.queue[ops.queue.length - 1].text).toBe('And db-3 after that.')
    // Files sent while the demo's reply runs queue too.
    expect(ops.takesAttachments).toBe(true)
    expect(await ops.sendWithAttachments('And this.', [{ name: 'plan.txt', type: 'text/plain', data: new Uint8Array([1]) } as never])).toBe(true)
    expect(ops.queue[ops.queue.length - 1].files?.map((file) => file.path.split('/').pop())).toEqual(['plan.txt'])
    ops.removeQueued(ops.queue[ops.queue.length - 1])
    await vi.advanceTimersByTimeAsync(10)
    expect(ops.queue).toHaveLength(3)
    ops.sendNow(ops.queue[0])
    await vi.advanceTimersByTimeAsync(10)
    expect(ops.queue).toHaveLength(2)
    expect(ops.state.items[ops.state.items.length - 1].content).toEqual({ kind: 'user', text: 'Then check the same on db-2.' })

    ops.stop()
    expect(ops.state.isRunning).toBe(false)
    expect(ops.queue).toHaveLength(2)
    expect(ops.queue.every((item) => item.isHeld)).toBe(true)

    // Resuming sends the first, and the next waits for its reply.
    ops.resumeQueue()
    expect(ops.state.isRunning).toBe(true)
    expect(ops.queue).toHaveLength(1)
    expect(ops.holdsQueue).toBe(false)
  })

  it('runs a goal', () => {
    const ops = work().thread('ops')
    expect(ops.goal?.status).toBe('active')
    expect(ops.goalPhase).toBe('working')
    ops.stopGoal()
    expect(ops.goalPhase).toBe('stopped')
    expect(goalStopReason(ops.goal!)).toEqual({ kind: 'byYou' })
    expect(ops.state.isRunning).toBe(false)
    ops.clearGoal()
    expect(ops.goal).toBeNull()
    ops.send('/goal Tidy the runbook')
    expect(ops.goal).toEqual(makeGoal('Tidy the runbook'))
    expect(ops.goalPhase).toBe('working')
  })

  it('answers an approval and a question locally', () => {
    const model = work()
    const forge = model.thread('forge')
    for (const approval of [...forge.approvals]) forge.answerApproval(approval, 'once')
    expect(forge.approvals).toEqual([])
    const scribe = model.thread('scribe')
    const question = scribe.questions[0]
    scribe.answerQuestion(question, { [question.questions[0].id]: [question.questions[0].choices[0] ?? 'Yes'] })
    expect(scribe.questions).toEqual([])
  })

  // As on the Mac: your posts and files show at once, and nobody answers.
  it('shows the launch room’s discussion, which takes your posts', () => {
    const room = work().room('room:launch')!
    expect(room.state.items.length).toBeGreaterThan(3)
    expect(room.members.map((member) => member.profile)).toEqual(['forge', 'atlas', 'scribe'])
    expect(room.leadId).toBe('forge')
    expect(room.canSend).toBe(true)
  })
})
