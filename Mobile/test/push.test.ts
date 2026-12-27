/** Real notifications for one Bot: this phone hears about that Bot only, and the other devices about the rest. */
import '../src/phone/globals'
import { runningApp, stopApp } from '../src/brain'
import { notificationChoices } from '@/model/notifications/choices'
import { api } from '../src/phone/api'
import { every, push } from '../src/push/push'
import { FakeGateway } from './fakeGateway'
import { installGateway } from './network'

const mockKept = new Map<string, string>()
jest.mock('../modules/notification-answers', () => ({ native: { allow: async () => true, permission: async () => 'authorized', shown: async () => [], show: async () => {}, remove: async () => {}, reading: async () => {}, addListener: () => ({ remove: () => {} }) } }))
jest.mock('../modules/notification-answers/push', () => ({
  realPush: {
    environment: () => 'sandbox',
    register: async () => 'ab'.repeat(32),
    kept: async (account: string) => mockKept.get(account) ?? null,
    keep: async (account: string, text: string) => Boolean(mockKept.set(account, text)),
    keepPictures: async (_gateway: string, pictures: object) => Boolean((mockPictures = Object.keys(pictures)))
  }
}))
let mockPictures: string[] = []
jest.mock('../src/outside/pictures', () => ({ drawnPicture: async () => 'picture.png', tintHex: () => '#000000' }))

interface Device {
  id: string
  muted: string[]
  relay?: string
}
const plugin = '/api/plugins/usual-bot'
let gateway: FakeGateway
/** What the gateway's plugin keeps: a Mac that hears everything, and an iPhone that muted a room. */
let devices: Map<string, Device>
let signUps: number

beforeEach(async () => {
  await stopApp()
  for (const { id } of (await api.app()).gateways) await api.removeGateway(id)
  mockKept.clear()
  gateway = new FakeGateway()
  gateway.others = ['ada', 'max']
  devices = new Map([
    ['mac', { id: 'mac', muted: [] }],
    ['iphone', { id: 'iphone', muted: ['room:planning'] }]
  ])
  signUps = 0
  const http = gateway.http.bind(gateway)
  gateway.http = (method, url, headers, body) => {
    const json = (value: object, status = 200) => ({ status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) })
    if (url.host === 'push-trial.usual.dev') return json({ id: 'trial', secret: 'secret', sendKey: `key-${++signUps}` }, 201)
    if (!url.pathname.startsWith(plugin)) return http(method, url, headers, body)
    const id = url.pathname.split('/devices/')[1]
    if (method === 'GET' && url.pathname.endsWith('/settings')) return json({ devices: [...devices.values()] })
    if (id && method === 'PUT') devices.set(id, { ...(devices.get(id) ?? { id, muted: [] }), ...(JSON.parse(body) as object) })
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
const open = async (bots = 3) => {
  const app = await runningApp()
  await until('the Bots', () => app.active!.contacts.length === bots)
  return app
}
const muted = () => Object.fromEntries([...devices.values()].map(({ id, muted }) => [id, [...muted].sort()]))

it('tells this phone about the chosen Bot only, and the others about all but it, until it’s off', async () => {
  await open()
  await push.turnOn('scout')
  expect([push.phase, push.bot, push.problem]).toEqual(['on', 'scout', null])
  expect(devices.get('trial')).toMatchObject({ relay: 'https://push-trial.usual.dev', send_key: 'key-1' })
  expect(muted()).toEqual({ mac: ['scout'], iphone: ['room:planning', 'scout'], trial: ['ada', 'max'] })

  await push.turnOff()
  expect([push.phase, push.bot]).toEqual(['off', null])
  expect(muted()).toEqual({ mac: [], iphone: ['room:planning'] })
})

it('tells this phone about every chat once it’s the only app, but not what you turned off', async () => {
  const app = await open()
  const { id } = app.active!
  await push.turnOn('scout')
  expect([push.hears(id, 'scout'), push.hears(id, 'ada')]).toEqual([true, false])
  expect(mockPictures).toEqual(['scout'])

  await push.turnOn(every)
  // The Mac hears about Scout again: nothing is this phone's alone.
  expect(muted()).toEqual({ mac: [], iphone: ['room:planning'], trial: [] })
  expect([push.hears(id, 'scout'), push.hears(id, 'ada')]).toEqual([true, true])
  expect(mockPictures.sort()).toEqual(['ada', 'max', 'scout'])
  await push.turnOff()
})

it('tells the gateway when you choose otherwise, and hides what Bots say', async () => {
  const app = await open()
  await push.turnOn('scout')
  expect(devices.get('trial')).toMatchObject({ previews: true })
  notificationChoices.set('previews', false)
  await until('the choice', () => (devices.get('trial') as { previews?: boolean }).previews === false)
  notificationChoices.set('previews', true)
  await until('the choice back', () => (devices.get('trial') as { previews?: boolean }).previews === true)
  expect(app.active!.onlineLink).not.toBeNull()
  await push.turnOff()
})

it('hands the Bot back to your other devices when you sign out', async () => {
  const app = await open()
  await push.turnOn('scout')
  await app.signOut(app.active!.id)
  await until('the others to hear again', () => !devices.get('mac')!.muted.includes('scout'))
  expect(muted()).toEqual({ mac: [], iphone: ['room:planning'] })
})

it('leaves a device that already muted the Bot as it was', async () => {
  devices.get('iphone')!.muted.push('scout')
  await open()
  await push.turnOn('scout')
  await push.turnOff()
  expect(muted()).toEqual({ mac: [], iphone: ['room:planning', 'scout'] })
})

it('stays on after a restart, and keeps a Bot made meanwhile quiet here', async () => {
  await open()
  await push.turnOn('scout')
  await stopApp()
  gateway.others.push('new')
  await open(4)
  await until('the new Bot to go quiet', () => devices.get('trial')!.muted.includes('new'))
  await until('on', () => push.phase === 'on')
  expect(signUps).toBe(1)
  await push.turnOff()
})

it('turns itself off when the Bot is deleted', async () => {
  await open()
  await push.turnOn('ada')
  await stopApp()
  gateway.others = ['max']
  await open(2)
  await until('off', () => push.phase === 'off' && push.bot === null)
  expect(muted()).toEqual({ mac: [], iphone: ['room:planning'] })
})
