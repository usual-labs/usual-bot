/** Getting started: the Welcome, signing in to a gateway of the test's own, and what a first sign-in leads to. */
import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { Alert, Linking, Share } from 'react-native'
import { chatPreferences } from '@/features/settings/chatPreferences'
import { local } from '@/lib/storage'
import type { AppModel } from '@/model/AppModel'
import { bringOverStore } from '@/model/bringOver/bringingOver'
import { firstRun } from '@/model/firstRun'
import { gatewaySetups } from '@/model/setup/gatewaySetup'
import App from '../App'
import { runningApp, startDemo, stopApp } from '../src/brain'
import { api } from '../src/phone/api'
import { FakeGateway } from './fakeGateway'
import { installGateway } from './network'

/** The page in the last web view, to load addresses in. */
const web: { props: { source: { uri: string }; onShouldStartLoadWithRequest: (request: { url: string }) => boolean } | null } = { props: null }
jest.mock('react-native-webview', () => ({
  WebView: (props: never) => {
    web.props = props
    return null
  }
}))
const mockScanner = { found: null as ((code: { text: string }) => void) | null, said: [] as string[], close: () => {} }
jest.mock('../modules/phone-parts', () => ({
  native: {
    canScanCodes: async () => true,
    canScanDocuments: async () => false,
    scanCode: () => new Promise<void>((resolve) => (mockScanner.close = resolve)),
    scannerSays: async (words: string) => void mockScanner.said.push(words),
    closeScanner: async () => mockScanner.close(),
    addListener: (_event: string, listener: (code: { text: string }) => void) => {
      if (_event === 'onCode') mockScanner.found = listener
      return { remove: () => {} }
    },
    setQuickActions: async () => {},
    takeQuickAction: async () => null,
    setBadge: async () => {},
    messaged: async () => {},
    forgetMessaged: async () => {}
  },
  markup: null,
  MarkupView: null
}))

const press = async (words: string | RegExp) => act(async () => fireEvent.press((await screen.findAllByText(words)).at(-1)!))
const pressLabel = async (label: string) => act(async () => fireEvent.press((await screen.findAllByLabelText(label)).at(-1)!))
const type = async (label: string, words: string) => act(async () => fireEvent.changeText(await screen.findByLabelText(label), words))
const alerts = () => jest.spyOn(Alert, 'alert').mockImplementation(() => {})
/** Presses the button named `words` in the last alert. */
const answer = (shown: jest.SpyInstance, words: string) => act(async () => shown.mock.calls.at(-1)![2].find((button: { text: string }) => button.text === words).onPress())

afterEach(() => jest.restoreAllMocks())

describe('with a gateway', () => {
  let gateway: FakeGateway
  beforeEach(async () => {
    await stopApp()
    for (const { id } of (await api.app()).gateways) await api.removeGateway(id)
    local.set('youreInShown', null)
    gateway = new FakeGateway()
    installGateway(gateway)
    await render(<App />)
  })
  const signIn = async () => {
    await type('Username', 'me')
    await type('Password', 'secret')
    await press('Sign In')
  }

  it('goes from the Welcome to You’re in, with the view to choose', async () => {
    await press('I use Hermes')
    await type('Gateway address', '100.101.102.103:9119')
    await press('Continue')
    await signIn()
    await screen.findByText('You’re in')
    await screen.findByText(/^\d Bots? on /)
    await press('Advanced')
    expect(chatPreferences.advancedView).toBe(true)
    await press('Start Chatting')
    await waitFor(() => expect(screen.queryByText('You’re in')).toBeNull())
    expect(firstRun(await runningApp()).youreIn).toBeNull()
  })

  it('opens Bring Over for someone moving, once signed in', async () => {
    await press('I’m moving from another bot')
    await screen.findByText('Connect to Hermes, then bring your bot over.')
    await type('Gateway address', '100.101.102.103:9119')
    await press('Continue')
    await signIn()
    expect(await screen.findByText('Where are you coming from?')).toBeTruthy()
    expect(screen.queryByText('You’re in')).toBeNull()
  })

  it('shares the Mac app with someone new, and says what went wrong with a code', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'dismissedAction', activityType: undefined })
    await press('I’m new to this')
    await press('Send Me the Mac Link')
    expect(share.mock.calls[0]![0]).toMatchObject({ url: 'https://usual.dev/bot' })
    await press('Hermes Cloud')
    await screen.findByText('Open Nous Portal')
    await type('Gateway address', 'http://hermes.example.com')
    await press('Continue')
    await screen.findByText('UB-SIGNIN-INSECURE')
    await press('Report a Problem')
    expect(await screen.findByText('What’s included')).toBeTruthy()
  })

  it('scans a setup code, asks, and adds its gateway', async () => {
    const shown = alerts()
    await press('Scan Code')
    await act(async () => mockScanner.found!({ text: 'https://hermes.example.com/menu' }))
    expect(mockScanner.said).toEqual(['That isn’t a Usual Bot setup code.'])
    await act(async () => mockScanner.found!({ text: 'usualbot://setup?address=http%3A%2F%2F100.101.102.103%3A9119&name=Studio' }))
    await waitFor(() => expect(shown).toHaveBeenCalled())
    expect(shown.mock.calls[0]![0]).toBe('Add 100.101.102.103:9119?')
    expect((await api.app()).gateways).toEqual([])
    await answer(shown, 'Add')
    await screen.findByText('Sign in to Studio')
    await signIn()
    await screen.findByText('You’re in')
  })

  it('adds a second gateway from a code, and Cancel goes back to the first', async () => {
    await press('I use Hermes')
    await type('Gateway address', '100.101.102.103:9119')
    await press('Continue')
    await signIn()
    await press('Start Chatting')
    const app = await runningApp()
    const first = app.active!.id
    const shown = alerts()
    await act(async () => gatewaySetups(app).offerScanned('usualbot://setup?address=https%3A%2F%2Fhermes.example.com&name=Studio'))
    await answer(shown, 'Add')
    await screen.findByText('Sign in to Studio')
    await press('Cancel')
    await waitFor(() => expect(app.active?.id).toBe(first))
    await waitFor(async () => expect((await api.app()).gateways.map((saved) => saved.id)).toEqual([first]))
  })

  it('keeps no gateway you never signed in to', async () => {
    await press('I use Hermes')
    await type('Gateway address', '100.101.102.103:9119')
    await press('Continue')
    await screen.findByLabelText('Username')
    expect((await api.app()).gateways).toHaveLength(1)
    await press('Use Another Gateway')
    await screen.findByLabelText('Gateway address')
    await waitFor(async () => expect((await api.app()).gateways).toEqual([]))
  })

  it('signs in on the gateway’s own page, in the app or in Safari', async () => {
    gateway.providers = [{ name: 'nous', display_name: 'Nous' }]
    const safari = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
    await press('I use Hermes')
    await type('Gateway address', '100.101.102.103:9119')
    await press('Continue')
    await press('Sign In with Nous')
    await waitFor(() => expect(web.props).not.toBeNull())
    const state = () => new URL(web.props!.source.uri).searchParams.get('state')
    const load = (url: string) => act(async () => void web.props!.onShouldStartLoadWithRequest({ url }))

    // Google turns the app away, so Safari does it, and the address comes back by hand.
    const shown = alerts()
    await load('https://accounts.google.com/signin')
    await answer(shown, 'Open Safari')
    expect(safari).toHaveBeenCalledWith(web.props!.source.uri)
    await type('The address it ended on', 'http://127.0.0.1:53682/callback?code=abc&state=other')
    await press('Finish Signing In')
    await screen.findByText(/doesn’t belong to this sign-in/)

    // The new page, not the first one still in hand: that one has ended, and leaves the address alone.
    const first = web.props!.source.uri
    await press('Sign In Another Way')
    await press('Sign In with Nous')
    await waitFor(() => expect(web.props!.source.uri).not.toBe(first))
    expect(screen.queryByText('Finish in Safari')).toBeNull()
    await load(`http://127.0.0.1:53682/callback?code=abc&state=${state()}`)
    await screen.findByText('You’re in')
  })
})

describe('on the demo', () => {
  let app: AppModel
  beforeEach(async () => {
    app = startDemo()
    await render(<App app={app} />)
    await screen.findAllByText(app.active!.contacts[0]!.name)
  })
  afterEach(() => app.stop())

  it('makes a first Bot from what it should help with, and opens its chat', async () => {
    await act(async () => {
      firstRun(app).choose('new')
      firstRun(app).afterSignIn(app.active!.summary)
    })
    await press('Research')
    const button = (await screen.findByText(/^Create \w+/)).props.children as string
    const name = button.replace('Create ', '')
    await screen.findByText('Finds things out and sums them up.')
    await pressLabel(`Edit ${name}`)
    await type('Role', 'Reads papers.')
    await press(button)
    await waitFor(() => expect(app.active!.contacts.find((bot) => bot.name === name)?.details?.description).toBe('Reads papers.'))
    await screen.findByPlaceholderText(`Ask ${name}`)
    expect(firstRun(app).requestedFirstBot).toBe(false)
  })

  it('asks before a setup link does anything, and says why one can’t', async () => {
    const shown = alerts()
    const offer = (address: string) => act(async () => gatewaySetups(app).offerScanned(`usualbot://setup?address=${encodeURIComponent(address)}`))
    await offer('https://third.example.com')
    await answer(shown, 'OK')
    await offer(app.gateways.find((gateway) => gateway.id !== app.active!.id)!.address)
    await answer(shown, 'Switch')
    expect(shown.mock.calls.map((call) => call[0])).toEqual(['Can’t Add third.example.com', expect.stringMatching(/^Switch to /), 'Can’t Use This Code'])
    await answer(shown, 'OK')
    expect(gatewaySetups(app).problem).toBeNull()
  })

  it('says when an import’s Bots are here, and turns on their routines', async () => {
    const gateway = app.active!
    const bots = gateway.contacts.filter((contact) => contact.kind === 'agent' && contact.id !== 'default').slice(0, 2)
    await act(async () => bringOverStore.set({ gateway: gateway.id, bots: bots.map((bot) => bot.name), notes: 2, skills: 1, routines: 3, leftBehind: ['Slack trigger'], leftBehindLine: 'Slack trigger', startedAt: 1 }, true))
    await screen.findByText('With 2 notes, 1 skill and 3 routines.')
    await screen.findByText('1 couldn’t come over')
    await pressLabel('Ask Hermes to rebuild them here')
    await waitFor(() => expect(screen.queryByText('With 2 notes, 1 skill and 3 routines.')).toBeNull())
    expect(bringOverStore.pending).toBeNull()
    expect(await screen.findByDisplayValue(/Slack trigger/)).toBeTruthy()
  })
})
