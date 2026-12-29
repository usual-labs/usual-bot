import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { ActionSheetIOS, Alert, Share } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { gatewayVaults } from '@/model/vault/vaults'
import App from '../App'
import { startDemo } from '../src/brain'
import { openProfile } from '../src/profile/BotProfile'

const mockWritten: Record<string, Uint8Array> = {}
jest.mock('expo-file-system', () => ({
  ...jest.requireActual('expo-file-system'),
  Paths: { cache: 'file:///cache' },
  Directory: class {
    exists = false
    create() {}
  },
  File: class {
    uri: string
    constructor(_folder: unknown, name: string) {
      this.uri = `file:///cache/backups/${name}`
    }
    create() {}
    write(bytes: Uint8Array) {
      mockWritten[this.uri] = bytes
    }
  }
}))

let app: AppModel
beforeEach(() => {
  app = startDemo()
})
afterEach(() => {
  jest.restoreAllMocks()
  app.stop()
})

const bot = (id = 'forge') => app.active!.contact(id)!
async function open(id = 'forge') {
  await render(<App app={app} />)
  await act(async () => openProfile(app.active!, id))
  await screen.findByText('This Chat')
}
const press = async (label: string | RegExp) => act(async () => fireEvent.press((await screen.findAllByLabelText(label)).at(-1)!))
const pressText = async (words: string | RegExp) => act(async () => fireEvent.press((await screen.findAllByText(words)).at(-1)!))
/** Picks `choice` from the menu `label` opens. */
async function pick(label: string | RegExp, choice: string) {
  const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((options, chosen) => chosen(options.options.findIndex((option) => option.replace('✓ ', '') === choice)))
  await press(label)
  sheet.mockRestore()
}
/** Says yes to the next alert. */
const agree = () => jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.at(-1)?.onPress?.())

it('shows the Bot, its chat’s settings and what each page has', async () => {
  await open()
  for (const words of ['Model', 'Notify Me', 'Routines', 'Apps', 'Vault', 'Skills', 'Allowed', 'Machine', 'Back Up', 'Hide Bot', 'Delete Bot']) expect(screen.getAllByText(words).length).toBeGreaterThan(0)
  await pressText('Skills')
  expect(await screen.findByText(/Type \/ in the chat/)).toBeTruthy()
})

it('lists what still runs, each with its own Stop', async () => {
  await open('ops')
  await pressText('Running in background')
  const { helpers } = app.active!.thread('ops').state.live
  expect(screen.getByLabelText('Stop what’s running in the background')).toBeTruthy()
  await press(`Stop ${helpers[0]!.goal}`)
  await waitFor(() => expect(screen.queryByText(helpers[0]!.goal)).toBeNull())
  expect(screen.getByText(helpers[1]!.goal)).toBeTruthy()
  await pressText(helpers[1]!.goal)
  expect(await screen.findByPlaceholderText('Tell this helper something')).toBeTruthy()
})

it('switches the chat’s model and mutes it', async () => {
  await open()
  await pick(/^Mute, /, 'For 1 Hour')
  expect(await screen.findByText('Unmute')).toBeTruthy()
  await pressText('Unmute')
  await waitFor(() => expect(screen.queryByText('Unmute')).toBeNull())
  await pressText('Model')
  expect((await screen.findAllByRole('button')).length).toBeGreaterThan(2)
})

it('makes a routine, runs it and deletes it', async () => {
  await open()
  await pressText('Routines')
  const list = profileFeatures(app.active!).routines(bot())
  await screen.findByText('Scheduled')
  const before = list.routines.length
  await press('New Routine')
  await pressText('Start from Scratch')
  await act(async () => fireEvent.changeText(await screen.findByLabelText('What to do'), 'Check our dependencies'))
  await pick(/^Repeats, /, 'Every week')
  await pick(/^Hour, /, '7:00 AM')
  expect(await screen.findByText(/^Every Monday at 7:00\sAM$/)).toBeTruthy()
  await pressText('Create')
  await waitFor(() => expect(list.routines).toHaveLength(before + 1))
  expect(list.routines.find((routine) => routine.prompt === 'Check our dependencies')).toMatchObject({ scheduleText: '0 7 * * 1' })

  await pressText(/^Check our dependencies/)
  expect(await screen.findByText('What to do')).toBeTruthy()
  agree()
  await pressText('Delete')
  await waitFor(() => expect(list.routines).toHaveLength(before))
})

it('adds an app of your own', async () => {
  await open()
  await pressText('Apps')
  const list = profileFeatures(app.active!).apps(bot())
  await press('New App')
  await pressText('Custom')
  await act(async () => fireEvent.changeText(await screen.findByLabelText('Name'), 'docs'))
  await act(async () => fireEvent.changeText(await screen.findByLabelText('Address'), 'https://hermes.example.com/mcp'))
  await pressText('Add')
  await waitFor(() => expect(list.server('docs')).toBeTruthy())
  await pressText('docs')
  expect(await screen.findByText('Test Connection')).toBeTruthy()
})

it('saves a login in the vault', async () => {
  await open()
  await pressText('Vault')
  const vault = gatewayVaults(app.active!).vault(bot())
  await waitFor(() => expect(vault.phase).toBe('ready'))
  await pick('New Item', 'Login')
  const typed: Record<string, string> = { Name: 'Example', 'Site, like https://example.com': 'https://hermes.example.com', 'Email, phone or username': 'me@example.com', Password: 'made up' }
  for (const [label, words] of Object.entries(typed)) await act(async () => fireEvent.changeText(await screen.findByLabelText(label), words))
  await pressText('Add')
  await waitFor(() => expect(vault.items.some((item) => item.label === 'Example')).toBe(true))
  expect(await screen.findByText('Example')).toBeTruthy()
})

it('makes a backup and hands it to the share sheet', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined })
  await open()
  await pressText('Back Up')
  await waitFor(() => expect(share).toHaveBeenCalled())
  const { url } = share.mock.calls[0]![0] as { url: string }
  expect(url).toMatch(/Forge backup \d{4}-\d{2}-\d{2}\.tar\.gz$/)
  expect([...mockWritten[url]!.slice(0, 2)]).toEqual([0x1f, 0x8b])
})

it('asks for the name before it deletes, over the profile, and both go', async () => {
  await open()
  await pressText('Delete Bot')
  await act(async () => fireEvent.changeText(await screen.findByLabelText(/Type the Bot’s name/), bot().name))
  await pressText('Delete')
  await waitFor(() => expect(app.active!.contact('forge')).toBeNull())
  await waitFor(() => expect(screen.queryByText('This Chat')).toBeNull())
})
