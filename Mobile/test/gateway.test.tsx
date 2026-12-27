/** The phone against a gateway of its own: signing in, a real turn with an approval, and a sign-in that ends. */
import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { local } from '@/lib/storage'
import App from '../App'
import { stopApp } from '../src/brain'
import { api } from '../src/phone/api'
import { FakeGateway, recorded } from './fakeGateway'
import { installGateway } from './network'

const { keychain } = (globalThis as unknown as { phoneKeeps: { keychain: Map<string, string> } }).phoneKeeps

let gateway: FakeGateway
let network: ReturnType<typeof installGateway>

beforeEach(async () => {
  await stopApp()
  for (const { id } of (await api.app()).gateways) await api.removeGateway(id)
  gateway = new FakeGateway()
  network = installGateway(gateway)
  // You're in has shown for it: `start.test.tsx` has that.
  local.setJSON('youreInShown', ['http://100.101.102.103:9119'])
})

const open = () => render(<App />)
const signIn = async (password = 'secret') => {
  await fireEvent.press(await screen.findByText('I use Hermes'))
  await fireEvent.changeText(await screen.findByLabelText('Gateway address'), '100.101.102.103:9119')
  await fireEvent.press(screen.getByText('Continue'))
  await fireEvent.changeText(await screen.findByLabelText('Username'), 'me')
  await fireEvent.changeText(screen.getByLabelText('Password'), password)
  await fireEvent.press(screen.getByText('Sign In'))
}

it('signs in, and answers what a Bot asks before it runs a command', async () => {
  await open()
  await signIn()
  await fireEvent.press(await screen.findByText('Scout'))
  // An app, not a web page: the gateway checks a page's Origin against its own address.
  expect(network.dialled[0]).toEqual({ url: 'ws://100.101.102.103:9119/api/ws?ticket=ticket', origin: 'usualbot://app' })

  const box = await screen.findByPlaceholderText('Message Scout')
  await waitFor(() => expect(gateway.called('session.resume')).toHaveLength(1))
  await fireEvent.changeText(box, 'Clean up')
  await fireEvent.press(await screen.findByLabelText('Send'))
  await fireEvent.press(await screen.findByText('Don’t allow'))
  await waitFor(() => expect(gateway.called('approval.respond')).toHaveLength(1))
  expect(gateway.called('approval.respond')[0]!.params).toEqual(recorded('approval.respond'))
  expect(await screen.findByText(/APPROVED_DONE/)).toBeTruthy()
  expect(gateway.called('prompt.submit').map((call) => call.params.text)).toEqual(['Clean up'])
})

it('says a password is wrong, and keeps none', async () => {
  await open()
  await signIn('guess')
  expect(await screen.findByText('The username or password is wrong.')).toBeTruthy()
  expect([...keychain.values()].join()).not.toMatch(/guess|access/)
  expect(network.dialled).toEqual([])
})

it('is still signed in the next time, and asks again once the gateway ends the sign-in', async () => {
  await open()
  await signIn()
  await screen.findByText('Scout')
  await screen.unmount()
  await stopApp()

  await open()
  await screen.findByText('Scout')
  gateway.isRevoked = true
  await act(async () => network.drop())
  expect(await screen.findByText('Sign In', undefined, { timeout: 10_000 })).toBeTruthy()
  expect(screen.queryByLabelText('Gateway address')).toBeNull()
}, 20_000)

it('says when the gateway can’t be reached, and comes back by itself', async () => {
  await open()
  await signIn()
  await screen.findByText('Scout')
  gateway.isUp = false
  await act(async () => network.drop())
  expect(await screen.findByText('Connecting…', undefined, { timeout: 5_000 })).toBeTruthy()
  gateway.isUp = true
  await waitFor(() => expect(screen.queryByText('Connecting…')).toBeNull(), { timeout: 15_000 })
}, 30_000)
