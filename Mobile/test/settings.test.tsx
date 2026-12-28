import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import * as Clipboard from 'expo-clipboard'
import { ActionSheetIOS, Alert, Appearance } from 'react-native'
import { chatPreferences } from '@/features/settings/chatPreferences'
import { countsAddress } from '@shared/usage'
import { reportProblem } from '@/features/report/reportRequests'
import type { AppModel } from '@/model/AppModel'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { alertsOf } from '@/model/notifications/alertRules'
import { notificationChoices } from '@/model/notifications/choices'
import { modelSetup } from '@/model/setup/modelSetup'
import { allBotsVoice } from '@/model/voice/allBotsVoice'
import { voicePreferences } from '@/model/voice/callSettings'
import { watch } from '@/model/watch/watch'
import App from '../App'
import { startDemo } from '../src/brain'
import { keptVoices } from '../src/phone/speech'
import { openSettings } from '../src/settings/Settings'
import { usage } from '../src/usage'

jest.mock('expo-speech', () => ({ getAvailableVoicesAsync: async () => [], speak: () => {}, stop: async () => {} }))

let app: AppModel
beforeEach(() => {
  app = startDemo()
})
afterEach(() => {
  jest.restoreAllMocks()
  app.stop()
})

const press = async (label: string | RegExp) => act(async () => fireEvent.press((await screen.findAllByLabelText(label)).at(-1)!))
const pressText = async (words: string | RegExp) => act(async () => fireEvent.press((await screen.findAllByText(words)).at(-1)!))
const flip = async (label: string, isOn: boolean) => act(async () => fireEvent((await screen.findAllByLabelText(label)).at(-1)!, 'valueChange', isOn))
/** Picks `choice` from the menu `label` opens. */
async function pick(label: string | RegExp, choice: string) {
  const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((options, chosen) => chosen(options.options.findIndex((option) => option.replace('✓ ', '') === choice)))
  await press(label)
  sheet.mockRestore()
}
/** Says yes to the next alert. */
const agree = () => jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.at(-1)?.onPress?.())

/** Settings, then the page `words` opens. */
async function open(...words: string[]) {
  await render(<App app={app} />)
  await act(async () => openSettings(() => {}))
  await screen.findByText('About Usual Bot')
  for (const word of words) await pressText(word)
}

it('lists the gateways, its pages and the trial’s own', async () => {
  await open()
  for (const words of ['Leave the Demo', 'Add Gateway', 'Usage', 'General', 'Notifications', 'Voice', 'Privacy', 'Report a Problem', 'Trials']) expect(screen.getAllByText(words).length).toBeGreaterThan(0)
  for (const gateway of app.gateways) expect(screen.getAllByText(gateway.name).length).toBeGreaterThan(0)
  const other = app.gateways.find((gateway) => gateway.id !== app.active!.id)!
  await pressText(other.name)
  await waitFor(() => expect(app.active!.id).toBe(other.id))
})

it('shows the gateway, updates its plugin and renames it', async () => {
  await open('Work')
  const checkup = gatewayCheckup(app.active!)
  await waitFor(() => expect(checkup.hasChecked).toBe(true))
  for (const words of ['Worth doing', 'Models and Keys', 'Plugins', 'Ask Hermes…', 'Address', 'Sign Out']) expect(screen.getAllByText(words).length).toBeGreaterThan(0)
  const rename = jest.spyOn(app, 'rename')
  await act(async () => fireEvent.changeText(screen.getByLabelText('Name'), 'Office '))
  await act(async () => fireEvent(screen.getByLabelText('Name'), 'blur'))
  expect(rename).toHaveBeenCalledWith(app.active!.id, 'Office')
})

it('opens the gateway’s lists of plugin updates and config problems', async () => {
  await open('Work')
  const checkup = gatewayCheckup(app.active!)
  await waitFor(() => expect(checkup.hasChecked).toBe(true))
  const kinds = checkup.worthDoing.map((row) => row.kind)
  expect(kinds).toEqual(expect.arrayContaining(['pluginUpdates', 'configProblems']))
  await pressText(/plugin updates?$|plugins? can update$|^\d+ plugin/)
  const { rows } = checkup.plugins
  expect(await screen.findByText(rows[0]!.check.name)).toBeTruthy()
})

it('makes another model the default, and adds a key', async () => {
  await open('Work', 'Models and Keys')
  const setup = modelSetup(app.active!)
  await screen.findByText('In use')
  agree()
  const provider = setup.providers.find((row) => row.slug !== setup.current?.provider)!
  await pick(/^Provider, /, provider.name)
  await pressText('Make Default…')
  await waitFor(() => expect(setup.current?.provider).toBe(provider.slug))
  const key = setup.keys!.find((row) => !row.isSet)!
  await pick(/^Add a key for, /, key.providerName)
  await act(async () => fireEvent.changeText(screen.getByLabelText(`${key.providerName} API key`), 'sk-made-up'))
  await pressText('Check and Save')
  await waitFor(() => expect(setup.keys!.find((row) => row.name === key.name)!.isSet).toBe(true), { timeout: 4_000 })
})

it('has the plugins, and asks Hermes for the browser', async () => {
  await open('Work', 'Plugins')
  for (const words of ['Usual Bot Plugin', 'Bot’s Browser', 'Bot’s Computer']) expect(await screen.findByText(words)).toBeTruthy()
  await press('Set up Bot’s Browser')
  await pressText(app.active!.contacts.find((contact) => contact.kind === 'agent')!.name)
  await press('Ask')
  expect((await screen.findByLabelText('Message to your main Bot')).props.value).toMatch(/browser view for|Turn browsing/)
  await press('Send')
  // Its chat takes the place of Settings.
  await waitFor(() => expect(screen.queryByText('About Usual Bot')).toBeNull())
})

it('changes the view, the theme and what chats show', async () => {
  const scheme = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {})
  await open('General')
  await pressText('Advanced')
  expect(chatPreferences.advancedView).toBe(true)
  await pressText('Simple')
  await pick(/^Theme, /, 'Dark')
  expect(scheme).toHaveBeenLastCalledWith('dark')
  await pick(/^Theme, /, 'Follow System')
  expect(scheme).toHaveBeenLastCalledWith('unspecified')
  await flip('Show posts from X', false)
  expect(chatPreferences.showsXPosts).toBe(false)
  await flip('Show posts from X', true)
})

it('shares nothing until you say so, then each day’s features once it’s over', async () => {
  const post = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 204 }))
  const counted = () => post.mock.calls.filter(([address]) => address === countsAddress).map(([, options]) => JSON.parse(String(options?.body)) as object)
  await open('Privacy')
  expect(usage.isOn).toBe(false)
  watch('used', { feature: 'call' })
  await act(async () => usage.seen())
  expect(counted()).toEqual([])
  await flip('Share anonymous usage', true)
  watch('used', { feature: 'call' })
  expect(counted()).toEqual([])
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
  localStorage.setItem('usual-bot.usage', JSON.stringify({ days: { [yesterday]: ['call'] } }))
  await act(async () => usage.seen())
  expect(counted()).toEqual([{ app: 'iphone', days: [{ day: yesterday, features: ['call'] }] }])
  await flip('Share anonymous usage', false)
  expect(localStorage.getItem('usual-bot.usage')).toBeNull()
  await pressText('What’s Shared')
  for (const words of ['Dictation', 'A Bot using something on your iPhone', /PostHog/, /no ID/]) expect(await screen.findByText(words)).toBeTruthy()
  expect(screen.queryByText('Quick Message')).toBeNull()
})

it('keeps the alerts and a chat’s level', async () => {
  await open('Notifications')
  await flip('Messages and replies', false)
  expect(notificationChoices.get('messages')).toBe(false)
  await flip('Messages and replies', true)
  await pick(/^Forge, /, 'Nothing')
  await waitFor(() => expect(alertsOf(app.active!).alerts('forge').level).toBe('none'))
})

it('shows usage for every Bot and for one', async () => {
  await open('Usage')
  expect(await screen.findByText('By Bot')).toBeTruthy()
  expect(screen.getByText(/^Busiest day: /)).toBeTruthy()
  await pressText('30 Days')
  await press(/ of all tokens$/)
  await waitFor(() => expect(screen.queryByText('By Bot')).toBeNull())
  expect(screen.getByLabelText('Period')).toBeTruthy()
})

it('gives every Bot one voice', async () => {
  await open('Voice')
  const voice = allBotsVoice(app.active!)
  await waitFor(() => expect(voice.spoken?.voice).toBe('en-US-AriaNeural'))
  expect(voice.voiceDiffers.length).toBeGreaterThan(0)
  agree()
  await press('Use this voice for all Bots')
  await waitFor(() => expect(voice.voiceDiffers).toEqual([]))
  await pick(/^Voice, Aria/, 'Brian')
  await waitFor(() => expect(voice.spoken?.voice).toBe('en-US-BrianNeural'))
  await pick(/^Speed, /, '1.5×')
  expect(voicePreferences.speed).toBe(1.5)
  await pick(/^Call engine, /, 'Gateway')
  expect(voicePreferences.engine).toBe('gateway')
  await pick(/^Call engine, /, 'Automatic')
  expect(voicePreferences.engine).toBe('')
})

it('puts the best of iOS’s voices first and leaves out the joke ones', () => {
  const voice = (identifier: string, language: string, quality = 'Default') => ({ identifier, name: identifier.split('.').at(-1)!, language, quality: quality as never })
  const kept = keptVoices([voice('com.apple.speech.synthesis.voice.Bells', 'en-US'), voice('com.apple.voice.compact.en-AU.Karen', 'en-AU'), voice('com.apple.voice.compact.en-US.Samantha', 'en-US'), voice('com.apple.voice.enhanced.de-DE.Anna', 'de-DE', 'Enhanced')], 'en-US')
  expect(kept.map(({ name, default: isBest }) => [name, isBest])).toEqual([
    ['Karen', false],
    ['Samantha', true],
    ['Anna (Enhanced)', true]
  ])
})

it('shows a report with nothing private in it, and copies it', async () => {
  const copied = jest.fn(async () => true)
  Object.assign(Clipboard, { setStringAsync: copied })
  watch('problem.something', { ms: 12, words: 'Ada’s chat' })
  await open()
  await act(async () => reportProblem())
  await act(async () => fireEvent.changeText(await screen.findByLabelText('What happened'), 'It stopped.'))
  await pressText('Copy Report')
  const [text] = copied.mock.calls[0] as unknown as [string]
  expect(text).toMatch(/It stopped\.[^]*iPhone, iOS/)
  expect(text).not.toMatch(/Ada/)
  expect(await screen.findByText('Copied')).toBeTruthy()
})
