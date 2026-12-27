/**
 * Port of NotificationActionTests.swift and the answering half of AgentNotificationsTests.swift, on
 * the demo app: answering a Bot from its notification's buttons, only a request the chat shows.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppInfo } from '@shared/api'
import { createDemoApp } from '@/demo'
import { memoryStore, NotificationChoices } from '@/model/notifications/choices'
import { NotificationCenter } from '@/model/notifications/center'
import {
  actionsFor,
  answerWhenLoaded,
  askFor,
  choiceTitle,
  notAnswerable,
  type NotificationResponse,
  parsePendingAnswer,
  parseResponse,
  responseOn
} from '@/model/notifications/answers'
import type { PushPlatform } from '@/model/notifications/platform'
import type { NotificationShelf } from '@/model/notifications/shelf'

const info: AppInfo = { build: { version: '1.0', build: 0, commit: 'test' }, demo: true, gateways: [], allowedGateways: [] }
const quick = { limitMs: 1_000, graceMs: 50, pollMs: 10 }
const allowOnce: NotificationResponse = { kind: 'approve', prompt: 'demo-approval', choice: 'once' }
const headline = (index: number, shown: string | null): NotificationResponse => ({ kind: 'pick', prompt: 'demo-question', index, shown })

function setUp(kept: unknown = null) {
  const app = createDemoApp(info, new URLSearchParams())
  app.start()
  const posted: Array<{ title: string; body: string; data: unknown; actions?: unknown }> = []
  let pending = kept
  const shelf: NotificationShelf = {
    show: async (title, options) => void posted.push({ title, body: options.body, data: options.data, ...(options.actions ? { actions: options.actions } : {}) }),
    shown: async () => [],
    remember: async () => undefined,
    takeAnswer: async () => {
      const taken = pending
      pending = null
      return taken
    }
  }
  const platform: PushPlatform = {
    support: () => 'ready',
    permission: () => 'granted',
    requestPermission: async () => 'granted',
    subscribe: async () => ({ endpoint: 'https://push.example.com/x', keys: {} }),
    unsubscribe: async () => undefined,
    deviceName: () => 'Chrome on Mac'
  }
  const center = new NotificationCenter(app, { choices: new NotificationChoices(memoryStore()), platform, shelf, presenceSender: () => ({ send: async () => undefined }) })
  center.start()
  return { app, center, model: app.active!, posted }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('what a notification offers', () => {
  it('asks an approval with or without Allow once, and a question’s choices when they fit', () => {
    const { model } = setUp()
    expect(askFor(model.thread('forge'), 'demo-approval')).toEqual({ kind: 'approval', allows_once: true })
    expect(askFor(model.thread('scribe'), 'demo-question')).toEqual({ kind: 'question', choices: ['Search that keeps up', 'Find anything in your docs', 'Something else'] })
    // A secret is answered in the chat.
    expect(askFor(model.thread('ledger'), model.thread('ledger').secrets[0].id)).toBeNull()
  })

  it('shows as many buttons as the browser has, and a question’s choices all or none', () => {
    const titles = (ask: Parameters<typeof actionsFor>[0], max: number) => actionsFor(ask, max).map((action) => action.title)
    expect(titles({ kind: 'approval', allows_once: true }, 2)).toEqual(['Allow Once', 'Don’t Allow'])
    expect(titles({ kind: 'approval', allows_once: false }, 2)).toEqual(['Don’t Allow'])
    expect(titles({ kind: 'question', choices: ['A', 'B', 'C'] }, 2)).toEqual([])
    expect(titles({ kind: 'question', choices: ['A', 'B', 'C'] }, 4)).toEqual(['A', 'B', 'C'])
    expect(titles({ kind: 'approval', allows_once: true }, 0)).toEqual([])
    expect(choiceTitle('y'.repeat(41))).toBe(`${'y'.repeat(39)}…`)
  })

  it('puts the buttons on the page’s own notification about a request', async () => {
    vi.stubGlobal('document', { visibilityState: 'hidden' })
    vi.stubGlobal('Notification', { maxActions: 2 })
    const { model, posted } = setUp()
    model.events.emit('alert', { contact: model.contact('forge')!, alert: { id: 'demo-approval', kind: 'needsYou', preview: 'Wants to run “psql”' } })
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toMatchObject({
      data: { prompt: 'demo-approval', ask: { kind: 'approval', allows_once: true } },
      actions: [
        { action: 'allow', title: 'Allow Once' },
        { action: 'deny', title: 'Don’t Allow' }
      ]
    })
  })
})

describe('answering in the chat', () => {
  it('answers an approval the chat shows, once', async () => {
    const { model } = setUp()
    expect(await answerWhenLoaded(model, 'forge', allowOnce, quick)).toEqual({ kind: 'done' })
    // The folder behind the command still asks.
    expect(model.thread('forge').approvals.map((approval) => approval.id)).toEqual(['demo-folder'])
    // Answered: a second answer isn't sent.
    expect(await answerWhenLoaded(model, 'forge', allowOnce, quick)).toEqual({ kind: 'settled' })
  })

  it('picks the question’s choice the button said, and not when the question changed', async () => {
    const { model } = setUp()
    expect(await answerWhenLoaded(model, 'scribe', headline(1, 'Something else'), quick)).toEqual({ kind: 'failed', reason: 'The question changed. Open the chat to answer it.' })
    expect(model.thread('scribe').questions).toHaveLength(1)
    expect(await answerWhenLoaded(model, 'scribe', headline(1, 'Find anything in your docs'), quick)).toEqual({ kind: 'done' })
    expect(model.thread('scribe').questions).toEqual([])
  })

  it('takes an answer of your own, where a notification has a field for one', async () => {
    const { model } = setUp()
    const answers = vi.spyOn(model.thread('scribe'), 'answerQuestion')
    expect(await answerWhenLoaded(model, 'scribe', { kind: 'answer', prompt: 'demo-question', text: 'Neither, ask Forge' }, quick)).toEqual({ kind: 'done' })
    expect(answers.mock.calls[0]![0].id).toBe('demo-question')
    expect(Object.values(answers.mock.calls[0]![1])).toEqual([['Neither, ask Forge']])
    expect(await answerWhenLoaded(model, 'scribe', { kind: 'answer', prompt: 'demo-question', text: 'Again' }, quick)).toEqual({ kind: 'settled' })
  })

  it('answers nothing in a room, or from another gateway', async () => {
    const { app, model } = setUp()
    expect(await answerWhenLoaded(model, 'room:launch', allowOnce, quick)).toEqual({ kind: 'failed', reason: 'Open the room to answer.' })
    expect(notAnswerable(app, 'demo-home')).toBe('It’s from your other gateway. Open it to answer.')
    expect(notAnswerable(app, null)).toBe('It doesn’t say which gateway it’s from. Open Usual Bot to answer.')
    expect(notAnswerable(app, 'demo-work')).toBeNull()
  })

  it('sends a typed answer to the question, and a reply as a message of yours', async () => {
    const { model } = setUp()
    expect(await answerWhenLoaded(model, 'scribe', { kind: 'answer', prompt: 'demo-question', text: 'Search, faster' }, quick)).toEqual({ kind: 'done' })
    expect(model.thread('scribe').questions).toEqual([])
    expect(await answerWhenLoaded(model, 'tutor', { kind: 'reply', text: 'Tomorrow at six' }, quick)).toEqual({ kind: 'done' })
    expect(model.thread('tutor').state.items.some(({ content }) => content.kind === 'user' && content.text === 'Tomorrow at six')).toBe(true)
    expect(await answerWhenLoaded(model, 'room:launch', { kind: 'reply', text: 'Go ahead' }, quick)).toEqual({ kind: 'done' })
  })

  it('keeps a reply in the message box when it would answer a question you haven’t seen, or can’t go', async () => {
    const { model } = setUp()
    const asked = await answerWhenLoaded(model, 'scribe', { kind: 'reply', text: 'Thanks' }, quick)
    expect(asked).toEqual({ kind: 'failed', reason: 'Scribe is waiting on a question. Your message is in its message box.' })
    expect(model.drafts.text('scribe')).toContain('Thanks')
    expect(model.thread('scribe').questions).toHaveLength(1)
    const lost = await answerWhenLoaded(model, 'nobody', { kind: 'reply', text: 'Hello' }, quick)
    expect(lost).toMatchObject({ kind: 'failed', reason: expect.stringContaining('message box') })
    expect(model.drafts.text('nobody')).toBe('Hello')
  })

  it('reads what was pressed or typed on the desktop app’s notification', () => {
    const approval = { prompt: 'p1', ask: { kind: 'approval' as const, allows_once: true } }
    const question = { prompt: 'p2', ask: { kind: 'question' as const, choices: ['A', 'B'] } }
    expect(responseOn(approval, { action: 'allow' })).toEqual({ kind: 'approve', prompt: 'p1', choice: 'once' })
    expect(responseOn(approval, { action: 'deny' })).toEqual({ kind: 'approve', prompt: 'p1', choice: 'deny' })
    expect(responseOn(question, { action: 'choice.1' })).toEqual({ kind: 'pick', prompt: 'p2', index: 1, shown: 'B' })
    expect(responseOn(question, { text: ' Neither ' })).toEqual({ kind: 'answer', prompt: 'p2', text: 'Neither' })
    expect(responseOn({}, { text: 'On it' })).toEqual({ kind: 'reply', text: 'On it' })
    expect(responseOn({}, { text: '  ' })).toBeNull()
    expect(responseOn(question, { action: 'allow' })).toBeNull()
  })

  it('takes only what a worker could have sent', () => {
    expect(parseResponse({ kind: 'approve', prompt: 'p', choice: 'always' })).toBeNull()
    expect(parseResponse({ kind: 'pick', prompt: 'p', index: -1 })).toBeNull()
    expect(parseResponse({ kind: 'pick', prompt: 'p', index: 2 })).toEqual({ kind: 'pick', prompt: 'p', index: 2, shown: null })
    expect(parseResponse({ kind: 'answer', prompt: 'p', text: '  ' })).toBeNull()
    expect(parseResponse({ kind: 'answer', prompt: 'p', text: ' Yes ' })).toEqual({ kind: 'answer', prompt: 'p', text: 'Yes' })
    const now = Date.now()
    expect(parsePendingAnswer({ gateway: 'gw', chat: 'forge', response: allowOnce, at: now - 1_000 }, now)).not.toBeNull()
    expect(parsePendingAnswer({ gateway: 'gw', chat: 'forge', response: allowOnce, at: now - 120_000 }, now)).toBeNull()
  })
})

describe('the tab', () => {
  it('answers what the worker hands it, and says so only when it didn’t go', async () => {
    vi.useFakeTimers()
    const { center, model, posted } = setUp()
    await center.answer('demo-work', 'forge', allowOnce)
    expect(model.thread('forge').approvals.map((approval) => approval.id)).toEqual(['demo-folder'])
    expect(posted).toEqual([])

    const again = center.answer('demo-work', 'forge', allowOnce)
    await vi.advanceTimersByTimeAsync(2_500)
    await again
    expect(posted.map((item) => item.title)).toEqual(['Already answered'])

    await center.answer('demo-home', 'forge', allowOnce)
    expect(posted[1]).toMatchObject({ title: 'Your answer to Forge didn’t send', data: { gateway: 'demo-home', chat: 'forge' } })
  })

  it('opens the chat for what it can’t read', async () => {
    const { center } = setUp()
    const opened: unknown[] = []
    center.events.on('open', (event) => opened.push(event))
    await center.answer('demo-work', 'forge', { kind: 'reply', text: ' ' })
    expect(opened).toEqual([{ gatewayId: 'demo-work', chat: 'forge' }])
  })

  it('gives the answer kept for the tab the worker opened', async () => {
    const { model } = setUp({ gateway: 'demo-work', chat: 'forge', response: { kind: 'approve', prompt: 'demo-approval', choice: 'deny' }, at: Date.now() })
    await vi.waitFor(() => expect(model.thread('forge').approvals.map((approval) => approval.id)).toEqual(['demo-folder']))
  })
})
