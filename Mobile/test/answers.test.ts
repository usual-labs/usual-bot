/** An answer typed on a notification, with no screen open: what reaches the gateway, and what you're told. */
import '../src/phone/globals'
import type { TypedAnswer } from '../modules/notification-answers'
import { hearAnswers } from '../src/answers'
import { runningApp, stopApp } from '../src/brain'
import { recordDetail } from '../src/NotificationTest'
import { api } from '../src/phone/api'
import { FakeGateway } from './fakeGateway'
import { installGateway } from './network'

const mockPhone = { waiting: [] as TypedAnswer[], told: [] as Array<{ id: string; title: string; body: string; steps: Record<string, number> }>, nudge: () => {} }
jest.mock('../modules/notification-answers', () => ({
  native: {
    addListener: (_name: string, listener: () => void) => void (mockPhone.nudge = listener),
    take: async () => mockPhone.waiting.shift() ?? null,
    finish: async (id: string, title: string, body: string, steps: Record<string, number>) => void mockPhone.told.push({ id, title, body, steps })
  }
}))

let gateway: FakeGateway
let network: ReturnType<typeof installGateway>
let gatewayId: string

beforeEach(async () => {
  await stopApp()
  for (const { id } of (await api.app()).gateways) await api.removeGateway(id)
  gateway = new FakeGateway()
  network = installGateway(gateway)
  gatewayId = (await api.addGateway({ address: '100.101.102.103:9119' })).id
  await api.providers(gatewayId)
  await api.signIn(gatewayId, { provider: 'basic', username: 'me', password: 'secret' })
  mockPhone.waiting = []
  mockPhone.told = []
})
afterAll(stopApp)

const until = async (what: string, done: () => boolean, ms = 8_000) => {
  for (const start = Date.now(); !done(); await new Promise((resolve) => setTimeout(resolve, 10))) if (Date.now() - start > ms) throw new Error(`Timed out: ${what}`)
}
const typed = (text: string, at = Date.now()): TypedAnswer => ({ id: `answer-${text}`, gateway: gatewayId, chat: 'scout', name: 'Scout', text, at, since: at })
const sent = () => gateway.called('prompt.submit').map((call) => call.params)

it('starts the app for an answer, sends it and says how long it took', async () => {
  mockPhone.waiting = [typed('On my way')]
  hearAnswers()
  await until('the answer', () => mockPhone.told.length > 0)
  expect(sent().map((params) => params.text)).toEqual(['On my way'])
  expect(mockPhone.told[0]).toMatchObject({ id: 'answer-On my way', title: 'Scout got your answer', body: expect.stringMatching(/^It took \d\.\d s\.$/) })
  const { code, kept, connected, ready, taken } = mockPhone.told[0]!.steps
  expect([code, kept, connected, ready, taken]).toEqual([code, kept, connected, ready, taken].sort())

  // The app is running now: the next one goes on the same connection.
  await until('the chat', () => network.dialled.length === 1)
  mockPhone.waiting = [typed('Again')]
  mockPhone.nudge()
  await until('the second answer', () => mockPhone.told.length > 1)
  expect(sent().map((params) => params.text)).toEqual(['On my way', 'Again'])
  expect(network.dialled).toHaveLength(1)
})

it('sends the answer before it asks for anything else, as the gateway takes one thing at a time', async () => {
  gateway.others = ['atlas', 'forge', 'ledger']
  // The app has been here before, so it knows the Bots with no connection.
  const app = await runningApp()
  await until('the Bots', () => app.active!.contact('scout') !== undefined && app.active!.onlineLink !== null)
  await until('the chat', () => app.active!.existingThread('scout')?.canSend === true)
  app.active!.saveNow()
  await stopApp()
  gateway.calls = []

  mockPhone.waiting = [typed('On my way')]
  hearAnswers()
  await until('the answer', () => mockPhone.told.length > 0)
  const before = gateway.calls.slice(0, gateway.calls.findIndex((call) => call.method === 'prompt.submit'))
  // The app says who it is, opens this chat and looks at its goal: nothing about other Bots.
  expect(before.map((call) => call.method).sort()).toEqual(['client.capabilities', 'client.capabilities', 'session.control.read', 'session.resume'])
  expect(before.flatMap((call) => call.params.profile ?? [])).toEqual(['scout', 'scout'])
  // Then the rest, as ever.
  await until('the other chats', () => gateway.called('session.resume').length > 1)
  expect(gateway.called('profiles.list').length).toBeGreaterThan(0)
})

it('finds out that the connection died while the phone slept, and sends the answer once', async () => {
  const app = await runningApp()
  await until('the chat', () => app.active!.existingThread('scout')?.canSend === true)
  network.dieUnheard()
  mockPhone.waiting = [typed('Still here')]
  hearAnswers()
  await until('the answer', () => mockPhone.told.length > 0, 12_000)
  expect(mockPhone.told[0]!.title).toBe('Scout got your answer')
  expect(sent().map((params) => params.text)).toEqual(['Still here'])
  expect(network.dialled).toHaveLength(2)
}, 15_000)

it('keeps an answer it couldn’t send, and sends it once the next time the app is open', async () => {
  // The app has been here before, so it knows the Bot with no connection.
  const app = await runningApp()
  await until('the Bots', () => app.active!.contact('scout') !== undefined && app.active!.onlineLink !== null)
  app.active!.saveNow()
  await stopApp()
  gateway.isUp = false

  // Typed 21 of the 22 seconds ago.
  mockPhone.waiting = [typed('Later', Date.now() - 21_000)]
  hearAnswers()
  await until('the answer', () => mockPhone.told.length > 0)
  expect(mockPhone.told[0]).toMatchObject({ title: 'Your answer to Scout is waiting' })
  expect(sent()).toEqual([])

  // iOS ended the app; you open it later.
  await stopApp()
  gateway.isUp = true
  await runningApp()
  await until('the kept answer', () => sent().length > 0)
  expect(sent()).toMatchObject([{ text: 'Later' }])
})

it('says why an answer can’t go', async () => {
  mockPhone.waiting = [{ ...typed('Hi'), gateway: 'another' }]
  hearAnswers()
  await until('the refusal', () => mockPhone.told.length > 0)
  expect(mockPhone.told[0]).toMatchObject({ title: 'Your answer to Scout didn’t send', body: 'You’ve signed out of the gateway it’s from.' })

  mockPhone.waiting = [typed('/new')]
  mockPhone.nudge()
  await until('the command', () => mockPhone.told.length > 1)
  expect(mockPhone.told[1]!.body).toBe('Commands go from the chat, so this one is in its message box.')
  expect((await runningApp()).active!.drafts.text('scout')).toBe('/new')
  expect(sent()).toEqual([])
})

it('says where the time went', () => {
  const at = new Date(2026, 11, 27, 9, 5, 0).getTime()
  const record = { id: '1', name: 'Scout', at: at + 300, since: at, launch: at + 200, hadWindow: false, startedCode: true }
  expect(recordDetail({ ...record, steps: { code: at + 900, connected: at + 1_600, taken: at + 2_100 } })).toMatch(/The app was closed\. Starting 0\.9 s, connecting 0\.7 s, sending 0\.5 s\.$/)
  expect(recordDetail({ ...record, startedCode: false })).toMatch(/The app was asleep or open\.$/)
})
