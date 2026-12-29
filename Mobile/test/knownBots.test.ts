/** The Bots the share sheet and Siri list. */
import '../src/phone/globals'
import type { AppModel } from '@/model/AppModel'
import { local } from '@/lib/storage'
import type { KnownBot } from '../modules/share-box'
import { shareKnownBots } from '../src/knownBots'

const mockKept: KnownBot[][] = []
jest.mock('../modules/share-box', () => ({ native: { keepBots: async (bots: KnownBot[]) => (mockKept.push(bots), true) } }))

const bot = (gateway: string, name: string): KnownBot => ({ gateway, gatewayName: gateway, id: name.toLowerCase(), name, isRoom: false })
const following = (id: string, ...names: string[]) => ({
  id,
  summary: { name: id, address: 'https://hermes.example.com' },
  contacts: names,
  orderedContacts: names.map((name) => ({ id: name.toLowerCase(), name, kind: 'agent' })),
  subscribe: () => () => {}
})
type Followed = (gateway: ReturnType<typeof following> | null) => void

function follow(active: ReturnType<typeof following> | null, ...ids: string[]) {
  const app = { active, gateways: ids.map((id) => ({ id })), events: { on: (_: string, heard: Followed) => (changed = heard) } }
  let changed: Followed = () => {}
  shareKnownBots(app as unknown as AppModel)
  return { app, leave: () => ((app.gateways = []), changed(null)) }
}
const names = () => mockKept.at(-1)?.map(({ name }) => name)

beforeEach(() => {
  jest.useFakeTimers()
  mockKept.length = 0
  local.setJSON('knownBots', { home: [bot('home', 'Ada')], work: [bot('work', 'Bo')] })
})
afterEach(() => jest.useRealTimers())

it('keeps the Bots of a gateway that hasn’t answered yet', async () => {
  follow(following('home'), 'home', 'work')
  await jest.advanceTimersByTimeAsync(2_500)
  expect(names()).toEqual(['Ada', 'Bo'])
})

it('drops a gateway’s Bots once you leave it, the last one’s too', async () => {
  const { leave } = follow(following('home', 'Ada', 'Cy'), 'home')
  await jest.advanceTimersByTimeAsync(2_500)
  expect(names()).toEqual(['Ada', 'Cy'])
  leave()
  await jest.advanceTimersByTimeAsync(2_500)
  expect(names()).toEqual([])
})
