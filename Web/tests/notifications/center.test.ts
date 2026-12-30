/** The app's own alerts, in the window or as a notification, and taking them down. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppInfo } from '@shared/api'
import { createDemoApp } from '@/demo'
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import type { AgentAlert } from '@/model/chat/cachedThread'
import { memoryStore, NotificationChoices } from '@/model/notifications/choices'
import { NotificationCenter } from '@/model/notifications/center'
import { alertsOf } from '@/model/notifications/alertRules'
import { type NotificationHome, windowHome } from '@/model/notifications/home'
import { laterMs } from '@/model/notifications/later'
import type { NotificationShelf, ShownNotification } from '@/model/notifications/shelf'
import { announceResult, refreshInbox, routineInbox } from '@/model/routines/inbox'
import type { DemoInbox } from '@/demo/inbox'

const info: AppInfo = { build: { version: '1.0', build: 0, commit: 'test' }, demo: true, gateways: [] }

type Heard = Parameters<NotificationHome['listen']>[0]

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
    shown: async () => [...showing]
  }
  const choices = new NotificationChoices(memoryStore())
  let opened: Heard['opened'] = () => undefined
  const center = new NotificationCenter(app, { choices, canNotify: () => true, shelf, home: { ...windowHome, listen: (heard) => ((opened = heard.opened), () => undefined), ...home }, presenceSender: () => ({ send: async () => undefined }) })
  center.start()
  const inTab: string[] = []
  center.events.on('inTab', ({ words }) => inTab.push(words.title))
  const model = app.active!
  const say = (contactId: string, alert: AgentAlert) => model.events.emit('alert', { contact: model.contact(contactId)!, alert })
  return { app, center, choices, model, posted, showing, inTab, say, open: (about: ShownNotification['data']) => opened(about!) }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('NotificationCenter', () => {
  it('says it in the window while it shows', async () => {
    const { inTab, posted, say } = setUp()
    say('forge', { id: '1', kind: 'needsYou', preview: 'Can I deploy?' })
    await settle()
    expect(inTab).toEqual(['Forge needs you'])
    expect(posted).toEqual([])
  })

  it('posts a notification while the window is hidden, naming the gateway with two', async () => {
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

  it('posts a notification of a reply in the chat on screen once you’re in another app, though the window still shows, and counts it on the icon', async () => {
    let isFocused = true
    vi.stubGlobal('document', { visibilityState: 'visible', hasFocus: () => isFocused })
    let badge = 0
    const { center, model, posted } = setUp({ setBadge: (count) => (badge = count) })
    const thread = model.thread(model.contact('forge')!)
    model.setVisibleContact('forge')
    const goTo = (isInFront: boolean) => {
      isFocused = isInFront
      model['pageChanged'](true, isInFront)
    }
    goTo(true)
    const reply = (text: string) => {
      thread.apply({ type: 'message.start', payload: {} } as GatewayEvent)
      thread.apply({ type: 'message.complete', payload: { text, status: 'complete' } } as GatewayEvent)
    }
    reply('You see this.')
    await settle()
    const before = badge
    expect(before).toBe(center.badge(model))
    expect(posted).toEqual([])
    goTo(false)
    reply('You don’t see this.')
    await settle()
    expect(posted.map(({ body }) => body)).toEqual(['You don’t see this.'])
    expect(thread.unreadCount).toBe(1)
    expect(badge).toBe(before + 1)
    goTo(true)
    await settle()
    expect(thread.unreadCount).toBe(0)
    expect(badge).toBe(before)
  })

  it('takes the app it replaced off the gateway’s list once the plugin’s settings are read, once each', async () => {
    const app = createDemoApp(info, new URLSearchParams())
    app.start()
    const model = app.active!
    const asked: string[] = []
    Object.defineProperty(model, 'isDemo', { value: false })
    Object.defineProperty(model, 'http', { value: async (path: string, options?: { method?: string }) => void asked.push(`${options?.method} ${path}`) })
    const center = new NotificationCenter(app, {
      choices: new NotificationChoices(memoryStore()),
      home: { ...windowHome, listen: () => () => undefined, macName: async () => 'Studio' },
      presenceSender: () => ({ send: async () => undefined })
    })
    center.start()
    expect(asked).toEqual([])
    model.plugin.settings = { devices: [{ id: 'old', platform: 'mac', name: 'Studio' }] }
    model.plugin['changed']()
    model.plugin['changed']()
    await settle()
    expect(asked).toEqual([`DELETE ${model.plugin.path}/devices/old`])
    center.stop()
  })

  it('tells of a routine’s result as it lands, apart from the Bot’s chat, and opens the Inbox', async () => {
    vi.stubGlobal('document', { visibilityState: 'hidden' })
    const { center, model, open, posted } = setUp()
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
    open({ gateway: 'demo-work', chat: 'atlas', inbox: true })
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

  it('tells the gateway you’re at this Mac, in any app, unless it says nothing here', async () => {
    const app = createDemoApp(info, new URLSearchParams())
    app.start()
    const model = app.active!
    // What the demo leaves out: a gateway of its own, with the plugin.
    Object.defineProperty(model, 'isDemo', { value: false })
    Object.defineProperty(model.plugin, 'isInstalled', { value: true })
    Object.assign(model, { isPageVisible: false, isFocused: false })
    const choices = new NotificationChoices(memoryStore())
    let isAtMac = true
    let said: { active: boolean; chat: string | null } | null = null
    vi.useFakeTimers()
    const center = new NotificationCenter(app, {
      choices,
      home: { ...windowHome, listen: () => () => undefined, isAtMac: () => isAtMac },
      presenceSender: () => ({ send: async ({ active, chat }) => void (said = { active, chat }) })
    })
    center.start()
    const next = async () => {
      said = null
      await vi.advanceTimersByTimeAsync(5_000)
      return said
    }
    expect(await next()).toEqual({ active: true, chat: null })
    expect(await next()).toEqual({ active: true, chat: null })
    choices.setNotifies(model.id, false)
    expect(await next()).toEqual({ active: false, chat: null })
    expect(await next()).toBeNull()
    choices.setNotifies(model.id, true)
    expect(await next()).toEqual({ active: true, chat: null })
    isAtMac = false
    expect(await next()).toEqual({ active: false, chat: null })
    center.stop()
  })

  it('waits while nobody’s at this Mac, and stays quiet about what’s read or answered meanwhile', async () => {
    vi.stubGlobal('document', { visibilityState: 'hidden' })
    vi.useFakeTimers()
    let isAtMac = false
    const { app, model, posted, say } = setUp({ isAtMac: () => isAtMac })
    say('scribe', { id: '20', kind: 'message', preview: 'Draft ready.' })
    say('ops', { id: '21', kind: 'message', preview: 'Backed up.' })
    say('forge', { id: '22', kind: 'needsYou', preview: 'May I?' })
    await vi.advanceTimersByTimeAsync(laterMs - 1)
    expect(posted).toEqual([])
    app.events.emit('alertsCleared', { gatewayId: model.id, contactId: 'scribe' })
    model.events.emit('alertWithdrawn', '22')
    await vi.advanceTimersByTimeAsync(1)
    expect(posted.map(({ title }) => title)).toEqual(['Ops'])
    isAtMac = true
    say('scribe', { id: '23', kind: 'message', preview: 'And a second one.' })
    await vi.advanceTimersByTimeAsync(0)
    expect(posted.map(({ title }) => title)).toEqual(['Ops', 'Scribe'])
  })

  it('leaves what its gateway pushes to the push', async () => {
    let isPushed = true
    const { posted, inTab, say } = setUp({ isInFront: () => false, isPushed: () => isPushed })
    say('forge', { id: '7', kind: 'message', preview: 'Hi' })
    await settle()
    isPushed = false
    say('scribe', { id: '8', kind: 'message', preview: 'Hi' })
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
})
