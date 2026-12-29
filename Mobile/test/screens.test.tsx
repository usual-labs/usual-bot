/** A Bot's computer and its browser, against a gateway of the test's own. */
import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { ComponentProps, Ref } from 'react'
import { local } from '@/lib/storage'
import App from '../App'
import { stopApp } from '../src/brain'
import type { PageView } from '../src/PageView'
import { api } from '../src/phone/api'
import { FakeGateway } from './fakeGateway'
import { installGateway } from './network'

/** The page that draws the computer: what the app told it, and a way to speak for it. */
const mockPage = { told: [] as string[], says: null as ((message: object) => void) | null }
jest.mock('react-native-webview', () => ({
  WebView: function Page({ ref, onMessage }: ComponentProps<typeof PageView> & { ref?: Ref<unknown> }) {
    const { useImperativeHandle } = require('react')
    useImperativeHandle(ref, () => ({ injectJavaScript: (code: string) => mockPage.told.push(code) }))
    mockPage.says = (message) => onMessage?.({ nativeEvent: { data: JSON.stringify(message) } } as never)
    return null
  }
}))

let gateway: FakeGateway
let network: ReturnType<typeof installGateway>

beforeEach(async () => {
  await stopApp()
  for (const { id } of (await api.app()).gateways) await api.removeGateway(id)
  mockPage.told = []
  mockPage.says = null
  gateway = new FakeGateway()
  gateway.hasScreens = true
  network = installGateway(gateway)
  // You're in has shown for it: `start.test.tsx` has that.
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
/** From the page its name opens. */
async function openOnPage(row: string) {
  await fireEvent.press(await screen.findByHintText('Shows routines and details'))
  await fireEvent.press(await screen.findByText(row))
}
const says = (message: object) => act(async () => mockPage.says!(message))

it('takes over a Bot’s computer, and hands it back', async () => {
  await openScout()
  await openOnPage('Computer')
  expect(await screen.findByText('Scout is in control')).toBeTruthy()
  await waitFor(() => expect(gateway.called('display.observe')).toHaveLength(1))
  // The page is on screen once the app knows where to reach the computer.
  await waitFor(() => expect(mockPage.says).not.toBeNull())
  await says({ type: 'ready' })
  expect(mockPage.told).toEqual([expect.stringMatching(/^usual\.open\("ws:\/\/100\.101\.102\.103:9119\/api\/display\/ws\?display_ticket=watch", false\)/)])
  await says({ type: 'opened', ms: 1 })
  await says({ type: 'connected', ms: 2 })

  await fireEvent.press(screen.getByText('Take Over'))
  expect(await screen.findByText('You’re in control')).toBeTruthy()
  expect(mockPage.told.at(-1)).toBe('usual.control(true);true')
  await fireEvent.press(screen.getByText('Keyboard'))
  expect(screen.getByLabelText('Type on the computer')).toBeTruthy()

  await fireEvent.press(screen.getByText('Hand Back'))
  expect(await screen.findByText('Scout is in control')).toBeTruthy()
  expect(mockPage.told.at(-1)).toBe('usual.control(false);true')
  // The same picture all along.
  expect(gateway.called('display.observe')).toHaveLength(1)
})

it.each([
  ['with the plugin’s own ticket', false],
  ['with the plain one on an older Hermes', true]
])('shows a Bot’s browser %s', async (_name, isOlder) => {
  gateway.isOlder = isOlder
  await openScout()
  await openOnPage('Browser')
  expect(await screen.findByText('https://example.com/')).toBeTruthy()
  const feeds = network.dialled.filter(({ url }) => url.includes('/api/plugins/'))
  expect(feeds).toHaveLength(1)
  const { searchParams } = new URL(feeds[0]!.url)
  expect(searchParams.get('bot')).toBe('scout')
  // Never both: Hermes refuses a ticket in the address beside the plugin's own.
  expect(searchParams.get('ticket')).toBe(isOlder ? 'ticket' : null)
})
