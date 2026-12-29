/**
 * The message box's queue and its buttons, on the demo's Ops chat, which is replying with two
 * messages waiting (src/features/composer/QueuedMessages.tsx, ComposerButtons.tsx).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cornerButtons, type SendState } from '@/features/composer/ComposerButtons'
import { queuedLabel, queuedRowState } from '@/features/composer/QueuedMessages'
import { makeDemoGateway } from '@/demo'

const summary = { id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }

function ops() {
  const model = makeDemoGateway(summary, Date.now(), new URLSearchParams())
  model.start()
  return model.thread('ops')
}

describe('the queue', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('offers Send Now to steer with words, not with files a running reply can’t take', () => {
    const thread = ops()
    const [words, withFile] = thread.queue
    expect(queuedRowState(thread, words)).toMatchObject({ ready: true, canEdit: true, canSendNow: true, canRemove: true, sendNowHint: 'Steers the reply that’s running', sendNowOff: null })
    expect(queuedRowState(thread, withFile)).toMatchObject({ canEdit: true, canSendNow: false, sendNowHint: 'A running reply can’t take files', sendNowOff: 'Sends when the reply ends. A running reply can’t take files.' })
    expect(queuedLabel(withFile)).toBe('Queued message: When both are done, write up what to delete and what to keep., with retention-policy.md')
  })

  it('queues behind the running reply, and Edit gives the text and files back to the box', async () => {
    const thread = ops()
    expect(thread.canQueue).toBe(true)
    thread.enqueue('And db-3 after that.')
    expect(thread.queue.map((item) => item.text)).toContain('And db-3 after that.')

    thread.editQueued(thread.queue[1])
    await vi.advanceTimersByTimeAsync(0)
    expect(thread.prefill).toBe('When both are done, write up what to delete and what to keep.')
    expect(thread.returnedAttachments.map((file) => file.name)).toEqual(['retention-policy.md'])
    expect(thread.queue.map((item) => item.text)).toEqual(['Then check the same on db-2.', 'And db-3 after that.'])
  })

  it('removes a message, and Send Now steers the reply with it', async () => {
    const thread = ops()
    thread.removeQueued(thread.queue[1])
    await vi.advanceTimersByTimeAsync(0)
    expect(thread.queue).toHaveLength(1)

    const before = thread.state.items.length
    thread.sendNow(thread.queue[0])
    await vi.advanceTimersByTimeAsync(0)
    expect(thread.queue).toHaveLength(0)
    expect(thread.state.items.length).toBeGreaterThan(before)
  })

  it('holds the queue when the reply is stopped, and Resume sends it again', async () => {
    const thread = ops()
    thread.stop()
    await vi.advanceTimersByTimeAsync(0)
    expect(thread.queue.every((item) => item.isHeld)).toBe(true)
    expect(queuedRowState(thread, thread.queue[0])).toMatchObject({ ready: true, sendNowHint: 'Sends it as your next message' })
    thread.resumeQueue()
    expect(thread.queue.some((item) => item.isHeld)).toBe(false)
  })
})

describe('cornerButtons', () => {
  const idle: SendState = {
    isUploading: false,
    isRunning: false,
    hasNothingToSay: true,
    hasAttachments: false,
    dictating: false,
    inCall: false,
    canCall: true,
    canQueue: false
  }
  const kindOf = (state: SendState) => cornerButtons(state).kind

  it('offers a call in an empty box, and Send once there are words', () => {
    expect(kindOf(idle)).toBe('call')
    expect(kindOf({ ...idle, canCall: false })).toBe('none')
    expect(kindOf({ ...idle, hasNothingToSay: false })).toBe('send')
  })

  it('stops a reply from an empty box, and queues or steers with words', () => {
    const running = { ...idle, isRunning: true, canQueue: true }
    expect(kindOf(running)).toBe('stop')
    expect(kindOf({ ...running, hasNothingToSay: false })).toBe('queueAndSend')
    // Files can't steer: the queue is the way they go.
    expect(kindOf({ ...running, hasAttachments: true })).toBe('queue')
    // A room has no queue: its words go straight in.
    expect(kindOf({ ...running, canQueue: false, hasNothingToSay: false })).toBe('send')
  })

  it('keeps Stop in the corner of a wide page’s chat, with what you’d send left of it', () => {
    const running = { ...idle, canCall: false, isRunning: true, canQueue: true, stopsInCorner: true }
    expect(cornerButtons(running)).toEqual({ kind: 'none', stop: true })
    expect(cornerButtons({ ...running, hasNothingToSay: false })).toEqual({ kind: 'queueAndSend', stop: true })
    expect(cornerButtons({ ...running, hasAttachments: true })).toEqual({ kind: 'queue', stop: true })
    expect(cornerButtons({ ...running, dictating: true })).toEqual({ kind: 'queueAndSend', stop: true })
    // Between replies the mic holds the corner, and Send does in a call, which has the microphone.
    expect(cornerButtons({ ...running, isRunning: false })).toEqual({ kind: 'none', stop: false })
    expect(cornerButtons({ ...running, isRunning: false, canQueue: false, inCall: true })).toEqual({ kind: 'send', stop: false })
  })

  it('says files are going up while they do', () => {
    expect(kindOf({ ...idle, isUploading: true, hasAttachments: true })).toBe('uploading')
  })
})
