/**
 * Port of UsualTests/AgentNotificationsTests.swift's `heard` and `clear` cases, on the demo app:
 * the page's own alerts, in the tab or as the browser's notification, and taking them down.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppInfo } from '@shared/api'
import { createDemoApp } from '@/demo'
import type { AgentAlert } from '@/model/chat/cachedThread'
import { memoryStore, NotificationChoices } from '@/model/notifications/choices'
import { NotificationCenter } from '@/model/notifications/center'
import { alertsOf } from '@/model/notifications/alertRules'
import { type NotificationHome, pageHome } from '@/model/notifications/home'
import type { PushPlatform } from '@/model/notifications/platform'
import type { NotificationShelf, ShownNotification } from '@/model/notifications/shelf'
import { announceResult, refreshInbox, routineInbox } from '@/model/routines/inbox'
import type { DemoInbox } from '@/demo/inbox'

const info: AppInfo = { build: { version: '1.0', build: 0, commit: 'test' }, demo: true, gateways: [], allowedGateways: [] }

function setUp(home?: Partial<NotificationHome>) {
  const app = createDemoApp(info, new URLSearchParams())
  app.start()
  const posted: Array<{ title: string; subtitle?: string; body: string; icon?: string; tag: string; silent: boolean; data: ShownNotification['data'] }> = []
  const showing: ShownNotification[] = []
  const shelf: NotificationShelf = {
    show: async (title, options) => {
      posted.push({ title, ...options })
      const notification: ShownNotification = { tag: options.tag, data: options.data, close: () => showing.splice(showing.indexOf(notification), 1) }
      showing.push(notification)
    },
    shown: async () => [...showing],
    remember: async () => undefined
  }
  const platform: PushPlatform = {
    support: () => 'ready',
    permission: () => 'granted',
    requestPermission: async () => 'granted',
    subscribe: async () => ({ endpoint: 'https://push.example.com/x', keys: {} }),
    unsubscribe: async () => undefined,
    deviceName: () => 'Chrome on Mac'
  }
  const choices = new NotificationChoices(memoryStore())
  const center = new NotificationCenter(app, { choices, platform, shelf, ...(home ? { home: { ...pageHome, ...home } } : {}), presenceSender: () => ({ send: async () => undefined }) })
  center.start()
  const inTab: string[] = []
  center.events.on('inTab', ({ words }) => inTab.push(words.title))
  const model = app.active!
  const say = (contactId: string, alert: AgentAlert) => model.events.emit('alert', { contact: model.contact(contactId)!, alert })
  return { app, center, choices, model, posted, showing, inTab, say }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('NotificationCenter', () => {
  it('says it in the tab while the page shows', async () => {
    const { inTab, posted, say } = setUp()
    say('forge', { id: '1', kind: 'needsYou', preview: 'Can I deploy?' })
    await settle()
    expect(inTab).toEqual(['Forge needs you'])
    expect(posted).toEqual([])
  })

  it('posts the browser’s notification while the page is hidden, naming the gateway with two', async () => {
    vi.stubGlobal('document', { visibilityState: 'hidden' })
    const { posted, choices, say } = setUp()
    choices.set('sound', false)
    say('scribe', { id: '2', kind: 'message', preview: 'Draft ready.' })
    await settle()
    expect(posted).toEqual([{ title: 'Scribe', subtitle: 'Work', body: 'Draft ready.', tag: 'demo-work/scribe', silent: true, typed: 'reply', data: { gateway: 'demo-work', chat: 'scribe', kind: 'message', alertId: '2' } }])
  })

  it('shows a message with the picture of the Bot that spoke, in a room too, but not with previews off', async () => {
    vi.stubGlobal('document', { visibilityState: 'hidden' })
    const { center, choices, posted, say } = setUp()
    center.pictures.draw = async (bot) => `data:image/png;base64,${bot.id}`
    say('room:launch', { id: '7', kind: 'message', subtitle: 'Scribe', sender: 'scribe', preview: 'Draft ready.' })
    await settle()
    expect(posted[0]).toMatchObject({ title: 'Scribe', subtitle: 'Work · Launch crew', icon: 'data:image/png;base64,scribe', data: { chat: 'room:launch' } })
    choices.set('previews', false)
    say('scribe', { id: '8', kind: 'message', preview: 'Draft ready.' })
    await settle()
    expect(posted[1].icon).toBeUndefined()
  })

  it('says nothing of a reply in the chat in front of you, even once you’ve stepped away', async () => {
    const { inTab, model, say } = setUp()
    model.setVisibleContact('forge')
    Object.assign(model, { isPageVisible: true, isFocused: true, isUserAway: true })
    say('forge', { id: '9', kind: 'message', preview: 'Done.' })
    say('ops', { id: '10', kind: 'message', preview: 'Done.' })
    say('forge', { id: '11', kind: 'needsYou', preview: 'May I?' })
    await settle()
    expect(inTab).toEqual(['Ops', 'Forge needs you'])
  })

  it('tells of a routine’s result as it lands, apart from the Bot’s chat, and opens the Inbox', async () => {
    vi.stubGlobal('document', { visibilityState: 'hidden' })
    const { center, model, posted } = setUp()
    const inbox = routineInbox(model)
    // What a gateway's Inbox does; the demo's stays as it was made.
    inbox.announce = (result) => announceResult(model, result)
    await refreshInbox(model)
    expect(posted).toEqual([])
    const backend = inbox.backend as DemoInbox
    backend.results = [{ ...backend.results[2], unread: true, sessionId: 'backups-2', preview: '## One paper\n\nIt covers **filtered search**.' }, ...backend.results]
    await refreshInbox(model)
    await settle()
    expect(posted).toHaveLength(1)
    expect(posted[0]).toMatchObject({ title: 'Ops filed a result', subtitle: 'Work · Verify last night’s backups', body: 'One paper', tag: 'demo-work/ops/inbox-ops/backups-2', data: { chat: 'ops', inbox: true } })
    // Read again: it's not news twice.
    await refreshInbox(model)
    expect(posted).toHaveLength(1)
    const opened: unknown[] = []
    center.events.on('open', (event) => opened.push(event))
    ;(center as unknown as { workerSaid(message: unknown): void }).workerSaid({ type: 'usualbot:open', gateway: 'demo-work', chat: 'atlas', inbox: true })
    expect(opened).toEqual([{ gatewayId: 'demo-work', chat: 'atlas', inbox: true }])
  })

  it('stays quiet about a muted chat and a kind turned off', async () => {
    const { inTab, choices, model, say } = setUp()
    await alertsOf(model).mute('forge', 'untilTurnedOn')
    choices.set('tasks', false)
    say('forge', { id: '3', kind: 'message', preview: 'Hi' })
    say('scribe', { id: '4', kind: 'taskFinished', preview: 'Done' })
    await settle()
    expect(inTab).toEqual([])
  })

  it('takes a withdrawn request and a read chat’s notifications down', async () => {
    vi.stubGlobal('document', { visibilityState: 'hidden' })
    const { app, model, showing, say } = setUp()
    say('forge', { id: '5', kind: 'needsYou', preview: 'Allow?' })
    say('scribe', { id: '6', kind: 'message', preview: 'Hello' })
    await settle()
    expect(showing).toHaveLength(2)
    model.events.emit('alertWithdrawn', '5')
    await settle()
    expect(showing.map((item) => item.tag)).toEqual(['demo-work/scribe'])
    app.events.emit('alertsCleared', { gatewayId: model.id, contactId: 'scribe' })
    await settle()
    expect(showing).toEqual([])
  })

  it('keeps to the chats its place lets it speak of, and leaves alone what’s pushed there', async () => {
    const { posted, inTab, say } = setUp({ isInFront: () => false, hears: (_, chat) => chat !== 'forge', isPushed: (_, chat) => chat === 'tutor' })
    say('forge', { id: '7', kind: 'message', preview: 'Hi' })
    say('tutor', { id: '8', kind: 'message', preview: 'Hi' })
    say('scribe', { id: '9', kind: 'message', preview: 'Hi' })
    await settle()
    expect([posted.map(({ data }) => data?.chat), inTab]).toEqual([['scribe'], []])
  })

  it('takes the number off the icon once you’ve signed out everywhere', async () => {
    const badges: number[] = []
    const { app } = setUp({ setBadge: (count) => badges.push(count) })
    await settle()
    expect(badges.at(-1)).toBeGreaterThan(0)
    app.gateways = []
    app.active = null
    app.events.emit('activeChanged', null)
    await settle()
    expect(badges.at(-1)).toBe(0)
  })

  it('shows this browser signed up in the demo, without sending anything', () => {
    const { center } = setUp()
    expect(center.device?.status).toBe('connected')
    expect(center.device?.isDemo).toBe(true)
  })
})
