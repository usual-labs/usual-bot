/** Messages from before the ones a chat opens with, against a gateway of the test's own. */
import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { local } from '@/lib/storage'
import App from '../App'
import { stopApp } from '../src/brain'
import { api } from '../src/phone/api'
import { FakeGateway } from './fakeGateway'
import { installGateway } from './network'

let gateway: FakeGateway

beforeEach(async () => {
  await stopApp()
  for (const { id } of (await api.app()).gateways) await api.removeGateway(id)
  gateway = new FakeGateway()
  installGateway(gateway)
  local.setJSON('youreInShown', ['http://100.101.102.103:9119'])
})

async function openScout() {
  await render(<App />)
  await fireEvent.press(await screen.findByText('I use Hermes'))
  await fireEvent.changeText(await screen.findByLabelText('Gateway address'), '100.101.102.103:9119')
  await fireEvent.press(screen.getByText('Continue'))
  await fireEvent.changeText(await screen.findByLabelText('Username'), 'me')
  await fireEvent.changeText(screen.getByLabelText('Password'), 'secret')
  await fireEvent.press(screen.getByText('Sign In'))
  await fireEvent.press(await screen.findByText('Scout'))
}
const older = (count: number) => Array.from({ length: count }, (_, n) => ({ role: n % 2 === 0 ? 'user' : 'assistant', text: `Older ${n}`, timestamp: 1_700_000_000 + n * 60, row_id: 100_000 + n }))
/** Scrolls the chat to `above` points under its first message, as iOS says it. */
const scrollNearStart = (above = 200) =>
  fireEvent.scroll(screen.getByTestId('messages'), { nativeEvent: { contentOffset: { x: 0, y: above }, contentSize: { width: 390, height: 6_000 }, layoutMeasurement: { width: 390, height: 800 }, contentInset: { top: 0, bottom: 0, left: 0, right: 0 } } })
/** Told as Hermes tells it: from the newest page back, each once. */
const cursors = () => gateway.called('session.transcript').map(({ params }) => (params.order === 'oldest' ? 'check' : (params.cursor ?? 'newest')))

it('loads older messages by itself near the start of a chat, and stops at the first', async () => {
  gateway.older = older(500)
  await openScout()
  expect(await screen.findByText('slow 1', { exact: false })).toBeTruthy()
  expect(await screen.findByLabelText('Loading older messages with Scout')).toBeTruthy()
  // Far from its start it waits.
  await scrollNearStart(4_000)
  expect(cursors()).toEqual(['check'])
  await scrollNearStart()
  await waitFor(() => expect(cursors()).toEqual(['check', 'newest']))
  await act(async () => {})
  await scrollNearStart()
  await waitFor(() => expect(cursors()).toEqual(['check', 'newest', '202']))
  await waitFor(() => expect(screen.queryByLabelText('Loading older messages with Scout')).toBeNull())
  await scrollNearStart()
  expect(cursors()).toHaveLength(3)
  expect(screen.queryByText(/new message/)).toBeNull()
}, 20_000)

it('leaves a chat that’s all there as it is', async () => {
  gateway.older = []
  await openScout()
  expect(await screen.findByText('slow 1', { exact: false })).toBeTruthy()
  await waitFor(() => expect(cursors()).toEqual(['check']))
  await scrollNearStart()
  expect(cursors()).toEqual(['check'])
  expect(screen.queryByLabelText('Loading older messages with Scout')).toBeNull()
}, 20_000)

it('says when older messages didn’t come, and tries again when you ask', async () => {
  gateway.older = older(20)
  const pages = gateway.older
  await openScout()
  expect(await screen.findByLabelText('Loading older messages with Scout')).toBeTruthy()
  gateway.older = null
  await scrollNearStart()
  expect(await screen.findByText('Couldn’t load older messages.')).toBeTruthy()
  // Not again by itself.
  await scrollNearStart()
  expect(cursors()).toEqual(['check', 'newest'])
  gateway.older = pages
  await fireEvent.press(screen.getByText('Try Again'))
  await waitFor(() => expect(screen.queryByText('Couldn’t load older messages.')).toBeNull())
  await waitFor(() => expect(screen.queryByLabelText('Loading older messages with Scout')).toBeNull())
}, 20_000)
