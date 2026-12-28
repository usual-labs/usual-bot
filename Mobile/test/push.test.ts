/** Notifications through Apple: what the gateway's plugin and the relay hear from this phone. */
import '../src/phone/globals'
import { notificationChoices } from '@/model/notifications/choices'
import { runningApp, stopApp } from '../src/brain'
import { api } from '../src/phone/api'
import { push } from '../src/push/push'
import { FakeGateway } from './fakeGateway'
import { installGateway } from './network'

const mockKept = new Map<string, string>()
const mockApple = { token: 'ab'.repeat(32) }
jest.mock('../modules/notification-answers', () => ({ native: { allow: async () => true, permission: async () => 'authorized', shown: async () => [], show: async () => {}, remove: async () => {}, reading: async () => {}, addListener: () => ({ remove: () => {} }) } }))
jest.mock('../modules/notification-answers/push', () => ({
  realPush: {
    environment: () => 'production',
    register: async () => mockApple.token,
    kept: async (account: string) => mockKept.get(account) ?? null,
    keep: async (account: string, text: string) => Boolean(mockKept.set(account, text))
  }
}))

const plugin = '/api/plugins/usual-bot'
type Device = Record<string, unknown> & { id: string }
let gateway: FakeGateway
/** What the gateway's plugin keeps. */
let devices: Map<string, Device>
/** What the relay was asked, and how it answers a phone it knows. */
let relayed: Array<{ method: string; path: string; body: Record<string, unknown> }>
let relayKnows: boolean
let pluginBreaks: boolean

beforeEach(async () => {
  await stopApp()
  for (const { id } of (await api.app()).gateways) await api.removeGateway(id)
  mockKept.clear()
  mockApple.token = 'ab'.repeat(32)
  gateway = new FakeGateway()
  devices = new Map([['mac', { id: 'mac' }]])
  relayed = []
  relayKnows = true
  pluginBreaks = false
  const http = gateway.http.bind(gateway)
  gateway.http = (method, url, headers, body) => {
    const json = (value: object, status = 200) => ({ status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) })
    if (url.host === 'push.usual.dev') {
      relayed.push({ method, path: url.pathname, body: JSON.parse(body) as Record<string, unknown> })
      return method === 'POST' ? json({ id: `phone-${relayed.length}`, secret: 'secret', sendKey: 'send' }, 201) : json({}, relayKnows ? 200 : 404)
    }
    if (!url.pathname.startsWith(plugin)) return http(method, url, headers, body)
    const id = url.pathname.split('/devices/')[1]
    if (method === 'GET' && url.pathname.endsWith('/settings')) return json({ version: '0.23.0', devices: [...devices.values()] })
    if (id && pluginBreaks) return json({ detail: 'The disk is full.' }, 500)
    if (id && method === 'PUT') devices.set(id, { ...devices.get(id), id, ...(JSON.parse(body) as object) })
    if (id && method === 'DELETE') devices.delete(id)
    return json({ ok: true })
  }
  installGateway(gateway)
  const { id } = await api.addGateway({ address: '100.101.102.103:9119' })
  await api.providers(id)
  await api.signIn(id, { provider: 'basic', username: 'me', password: 'secret' })
})
afterAll(stopApp)

const until = async (what: string, done: () => boolean) => {
  for (const start = Date.now(); !done(); await new Promise((resolve) => setTimeout(resolve, 10))) if (Date.now() - start > 8_000) throw new Error(`Timed out: ${what}`)
}
const open = async () => {
  const app = await runningApp()
  await until('an answer', () => push.phase === 'on' || push.phase === 'failed')
  return app.active!
}

it('signs up by itself, and leaves the talking to the gateway', async () => {
  const { id } = await open()
  expect([push.phase, push.problem, push.isPushed(id)]).toEqual(['on', null, true])
  expect(relayed).toEqual([{ method: 'POST', path: '/v1/devices', body: { token: 'ab'.repeat(32), environment: 'production', wake: true } }])
  expect(devices.get('phone-1')).toMatchObject({ relay: 'https://push.usual.dev', name: 'iPhone', platform: 'iphone', send_key: 'send', gateway: id, message: true, previews: true })
  expect(devices.has('mac')).toBe(true)
})

it('takes over the place the app before it had, so nothing notifies twice', async () => {
  mockKept.set('device', JSON.stringify({ id: 'before', secret: 'its secret', sendKey: 'its key', sealKey: 'seal', token: 'ab'.repeat(32), environment: 'production', wakes: true }))
  await open()
  expect(relayed).toEqual([])
  expect(devices.get('before')).toMatchObject({ send_key: 'its key', seal_key: 'seal' })
  expect(devices.size).toBe(2)
})

it('tells the relay when Apple calls the phone something else, and signs up again when it’s forgotten', async () => {
  await open()
  await stopApp()
  mockApple.token = 'cd'.repeat(32)
  await open()
  expect(relayed.at(-1)).toMatchObject({ method: 'PUT', path: '/v1/devices/phone-1', body: { token: 'cd'.repeat(32) } })
  await stopApp()
  mockApple.token = 'ef'.repeat(32)
  relayKnows = false
  await open()
  expect(relayed.at(-1)!.method).toBe('POST')
  expect(JSON.parse(mockKept.get('device')!)).toMatchObject({ id: 'phone-4', token: 'ef'.repeat(32) })
})

it('tells the gateway when you choose otherwise', async () => {
  await open()
  notificationChoices.set('previews', false)
  await until('the choice', () => devices.get('phone-1')!.previews === false)
  notificationChoices.set('previews', true)
  await until('the choice back', () => devices.get('phone-1')!.previews === true)
})

it('leaves the gateway’s list while its notifications are off, and comes back', async () => {
  const { id } = await open()
  notificationChoices.setNotifies(id, false)
  await until('leaving', () => !devices.has('phone-1'))
  expect(push.isPushed(id)).toBe(false)
  notificationChoices.setNotifies(id, true)
  await until('coming back', () => devices.has('phone-1') && push.isPushed(id))
})

it('says why it couldn’t, says the news itself meanwhile, and tries again when asked', async () => {
  pluginBreaks = true
  const { id } = await open()
  expect([push.phase, push.problem, push.isPushed(id)]).toEqual(['failed', 'The disk is full.', false])
  pluginBreaks = false
  push.tryAgain()
  await until('on', () => push.phase === 'on')
  expect(push.isPushed(id)).toBe(true)
})

it('is off the list once you sign out', async () => {
  const { id } = await open()
  await (await runningApp()).signOut(id)
  await until('leaving', () => !devices.has('phone-1'))
  expect(push.isPushed(id)).toBe(false)
})
