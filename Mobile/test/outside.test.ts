/** What comes from outside the app's screens: the share sheet, Siri, a notification's buttons, a Bot asking for the phone's calendar. */
import '../src/phone/globals'
import type { Work } from '../modules/notification-answers'
import type { SharedItem } from '../modules/share-box'
import { runningApp, stopApp } from '../src/brain'
import { api } from '../src/phone/api'
import { phoneAccess } from '../src/phone/access'
import { isTailnetHost } from '../src/phone/tailnet'
import { takeShared } from '../src/shared'
import { doWork } from '../src/work'
import { FakeGateway } from './fakeGateway'
import { installGateway } from './network'

const mockShared: SharedItem[] = []
jest.mock('../modules/share-box', () => ({ native: { keepBots: async () => false, take: async () => mockShared.splice(0) } }))
const mockRan: Array<{ operation: string; grants: string[]; calendars: string[] }> = []
jest.mock('../modules/phone-data', () => ({
  native: {
    permissions: async () => ({ calendar: 'allowed', reminders: 'allowed', contacts: 'denied', location: 'notAsked' }),
    ask: async (kind: string) => (kind === 'contacts' ? 'denied' : 'allowed'),
    calendars: async () => [{ id: 'home', title: 'Home', writable: true }],
    run: async (operation: string, _args: string, grants: string[], calendars: string[]) => {
      mockRan.push({ operation, grants, calendars })
      return JSON.stringify({ status: 'ok', observed_at: '2026-12-27T12:00:00Z', data: { events: [] } })
    }
  }
}))
const mockAlert = jest.fn()
jest.mock('react-native/Libraries/Alert/Alert', () => ({ __esModule: true, default: { alert: (...given: unknown[]) => mockAlert(...given) } }))

const plugin = '/api/plugins/hermes-mobile-app-connector'
let gateway: FakeGateway
let gatewayId: string
/** What the phone told Hermes Mobile: `METHOD path`, and with what. */
let told: Array<{ what: string; body: Record<string, unknown>; token?: string }>
let asked: object[]
let knowsPhone: boolean

beforeEach(async () => {
  await stopApp()
  for (const { id } of (await api.app()).gateways) await api.removeGateway(id)
  gateway = new FakeGateway()
  told = []
  asked = []
  knowsPhone = false
  const http = gateway.http.bind(gateway)
  gateway.http = (method, url, headers, body) => {
    if (!url.pathname.startsWith(plugin)) return http(method, url, headers, body)
    const json = (value: object, status = 200) => ({ status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) })
    const what = `${method} ${url.pathname.slice(plugin.length).replace(/usual-trial-[^/]+/, 'phone')}`
    told.push({ what, body: body ? (JSON.parse(body) as Record<string, unknown>) : {}, token: headers['x-hermes-mobile-device-token'] })
    if (what === 'GET /setup') return json({ protocol_version: 2 })
    if (what === 'PUT /devices/phone') knowsPhone = true
    if (what === 'POST /devices/phone/pending') return knowsPhone ? json({ requests: asked.splice(0) }) : json({ detail: 'unknown device' }, 403)
    return json({ ok: true })
  }
  installGateway(gateway)
  gatewayId = (await api.addGateway({ address: '100.101.102.103:9119' })).id
  await api.providers(gatewayId)
  await api.signIn(gatewayId, { provider: 'basic', username: 'me', password: 'secret' })
  mockRan.length = 0
  mockAlert.mockClear()
})
afterAll(stopApp)

const until = async (what: string, done: () => boolean, ms = 8_000) => {
  for (const start = Date.now(); !done(); await new Promise((resolve) => setTimeout(resolve, 10))) if (Date.now() - start > ms) throw new Error(`Timed out: ${what}`)
}
const open = async () => {
  const app = await runningApp()
  await until('the chat', () => app.active!.existingThread('scout')?.canSend === true)
  return app
}
const sent = () => gateway.called('prompt.submit').map((call) => call.params.text)
const shared = (fields: Partial<SharedItem>): SharedItem => ({ id: 'one', gateway: gatewayId, chat: 'scout', name: 'Scout', text: '', files: [], lost: 0, opened: 1, sent: 2, memoryMB: 40, ...fields })
const work = (kind: string, fields: Record<string, string>): Work => ({ id: `work-${kind}`, kind, at: Date.now(), until: Date.now() + 25_000, fields: { gateway: gatewayId, chat: 'scout', name: 'Scout', ...fields } })

describe('the share sheet', () => {
  it('sends what you shared once', async () => {
    const app = await open()
    mockShared.push(shared({ text: 'https://example.com' }))
    await takeShared(app)
    await takeShared(app)
    await until('the message', () => sent().length > 0)
    expect(sent()).toEqual(['https://example.com'])
  })

  it('says so when it was for another gateway, and sends nothing', async () => {
    const app = await open()
    mockShared.push(shared({ gateway: 'another', text: 'https://example.com' }))
    await takeShared(app)
    expect(mockAlert).toHaveBeenCalledWith('Not sent to Scout', expect.any(String))
    expect(sent()).toEqual([])
  })
})

describe('Siri and Shortcuts', () => {
  it('sends a message, starting the app for it', async () => {
    expect(await doWork(work('message', { text: 'On my way' }))).toEqual({})
    expect(sent()).toEqual(['On my way'])
  })

  it('says a long answer is still coming, rather than wait past iOS’s patience', async () => {
    // The recorded turn stops to ask for an approval, so it has no answer yet.
    const asking = work('ask', { text: 'What’s new?' })
    expect(await doWork({ ...asking, until: Date.now() + 4_000 })).toEqual({ answer: 'Scout is still working on it. The answer will be in the chat.' })
  })

  it('allows once what a Bot asked, from its notification', async () => {
    const app = await open()
    app.active!.thread('scout').send('Clean up')
    await until('the approval', () => app.active!.thread('scout').approvals.length > 0)
    const prompt = app.active!.thread('scout').approvals[0]!.id
    await doWork(work('respond', { prompt, picked: 'allow' }))
    await until('the answer', () => gateway.called('approval.respond').length > 0)
    expect(gateway.called('approval.respond')[0]!.params).toMatchObject({ choice: 'once' })
    // Already answered: it says so, and doesn't answer again.
    await expect(doWork(work('respond', { prompt, picked: 'deny' }))).rejects.toThrow(/isn’t waiting on this any more/)
    expect(gateway.called('approval.respond')).toHaveLength(1)
  })
})

describe('what Bots can use', () => {
  it('lets a Bot read the calendar once you turn it on, and nothing else', async () => {
    await open()
    await phoneAccess.set('scout', 'readsCalendar', true)
    const registered = told.find(({ what }) => what === 'PUT /devices/phone')!
    expect(registered.body).toMatchObject({ grants: ['calendar.read'], scope: { calendar_ids: ['home'], contact_fields: [] } })
    expect(registered.body.token).toHaveLength(64)

    asked = [
      { id: 'r1', operation: 'calendar.events', arguments: {}, lease: 'l1' },
      { id: 'r2', operation: 'reminders.list', arguments: {}, lease: 'l2' }
    ]
    await phoneAccess.answerAll()
    expect(mockRan).toEqual([{ operation: 'calendar.events', grants: ['calendar.read'], calendars: ['home'] }])
    const answers = told.filter(({ what }) => what.includes('/results/'))
    expect(answers.map(({ what, body }) => [what, body.lease, (body.result as { status: string }).status])).toEqual([
      ['POST /devices/phone/results/r1', 'l1', 'ok'],
      ['POST /devices/phone/results/r2', 'l2', 'unavailable']
    ])
    expect(answers[0]!.token).toBe(registered.body.token)

    // The gateway forgot this phone: it signs up again and answers.
    knowsPhone = false
    asked = [{ id: 'r3', operation: 'calendar.events', arguments: {}, lease: 'l3' }]
    await phoneAccess.answerAll()
    expect(mockRan).toHaveLength(2)

    // Off again: the gateway hears that nothing is shared.
    await phoneAccess.set('scout', 'readsCalendar', false)
    expect(told.at(-1)).toMatchObject({ what: 'PUT /devices/phone', body: { grants: [] } })
  })

  it('stays off when iOS says no', async () => {
    await open()
    await phoneAccess.set('scout', 'contacts', true)
    expect(phoneAccess.choices.scout?.contacts).toBeUndefined()
    expect(phoneAccess.problem).toMatch(/iOS doesn’t let/)
    expect(told.filter(({ what }) => what.startsWith('PUT'))).toEqual([])
  })
})

it('takes only a tailnet’s own addresses through the built-in Tailscale', () => {
  for (const host of ['100.64.0.1', '100.101.102.103', '100.127.255.254', 'mac.tail1234.ts.net', 'mac', '[fd7a:115c:a1e0::1]']) expect([host, isTailnetHost(host)]).toEqual([host, true])
  for (const host of ['100.63.0.1', '100.128.0.1', '192.168.1.5', 'hermes.example.com', 'localhost', '127.0.0.1', 'updates.usual.dev']) expect([host, isTailnetHost(host)]).toEqual([host, false])
})
