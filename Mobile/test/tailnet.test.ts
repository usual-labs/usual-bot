/** The built-in Tailscale with the app off screen: up while something goes on, and nothing else brings it back. */
import { AppState } from 'react-native'
import { tailnetFetch, TailnetSocket, tailscale } from '../src/phone/tailnet'
import { staying } from '../src/watch/recorder'

const mockNode = {
  addListener: () => ({ remove: () => {} }),
  start: async () => {},
  stop: jest.fn(async () => {}),
  suspend: jest.fn(async () => {}),
  request: jest.fn(async () => ({ status: 200, headers: {}, body: '', url: '' })),
  openSocket: jest.fn(async () => {})
}
jest.mock('../modules/tailnet', () => ({
  get native() {
    return mockNode
  }
}))

const address = 'http://100.101.102.103:9119'
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const say = (state: string) => {
  for (const [kind, hear] of (AppState.addEventListener as jest.Mock).mock.calls) if (kind === 'change') hear(state)
  return settle()
}

beforeAll(() => {
  tailscale.listen()
  tailscale.setOn(true)
})
beforeEach(() => say('active'))
afterEach(() => [mockNode.suspend, mockNode.request, mockNode.openSocket].forEach((made) => made.mockClear()))

it('rests when you leave with nothing going on, until you come back', async () => {
  await say('background')
  expect(mockNode.suspend).toHaveBeenCalledTimes(1)
  // A connection that tries again would start it, and iOS would then freeze it half awake.
  await expect(tailnetFetch(`${address}/api/status`)).rejects.toThrow(/rests/)
  const closed = jest.fn()
  new TailnetSocket(`ws://100.101.102.103:9119/api/ws`, [], { headers: {} }).addEventListener('close', closed)
  await settle()
  expect(closed).toHaveBeenCalledWith(expect.objectContaining({ code: 1006 }))
  expect(mockNode.request).not.toHaveBeenCalled()
  expect(mockNode.openSocket).not.toHaveBeenCalled()

  await say('active')
  expect((await tailnetFetch(`${address}/api/status`)).status).toBe(200)
})

it('goes on until the last thing under way is over', async () => {
  let finish = () => {}
  const upload = staying('upload', () => new Promise<void>((resolve) => (finish = resolve)))
  const over = tailscale.hold()
  await say('background')
  over()
  expect(mockNode.suspend).not.toHaveBeenCalled()
  expect((await tailnetFetch(`${address}/api/status`)).status).toBe(200)
  finish()
  await upload
  expect(mockNode.suspend).toHaveBeenCalledTimes(1)
})

it('goes on through a call, and leaves it alone while it’s off', async () => {
  tailscale.staysOn = () => true
  await say('background')
  expect(mockNode.suspend).not.toHaveBeenCalled()
  tailscale.staysOn = () => false
  tailscale.setOn(false)
  tailscale.rest()
  expect(mockNode.suspend).not.toHaveBeenCalled()
})
