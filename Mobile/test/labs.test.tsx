import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { ActionSheetIOS } from 'react-native'
import { leaveShadeDemo } from '@/demo/shades'
import type { AppModel } from '@/model/AppModel'
import { labs } from '@/model/settings/labs'
import { scoringKeys } from '@/model/settings/scoringKeys'
import App from '../App'
import { startDemo } from '../src/brain'
import { navigation, openChat } from '../src/navigation'
import { openSettings } from '../src/settings/Settings'

let app: AppModel
beforeEach(() => {
  app = startDemo()
})
afterEach(() => {
  labs.setStatusPlace('row')
  labs.setReplyBubbles(true)
  labs.setShades(false)
  app.stop()
})

async function open(id: string) {
  await render(<App app={app} />)
  await act(async () => openChat(id, app.active!.contact(id)!.name))
  await screen.findByHintText('Shows routines and details')
}
const top = () => navigation.getRootState()!.routes.at(-1)!.name

it('chooses where a Bot’s status shows in Settings › Labs', async () => {
  await render(<App app={app} />)
  await act(async () => openSettings(() => {}))
  await act(async () => fireEvent.press((await screen.findAllByText('Labs')).at(-1)!))
  const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((options, chosen) => chosen(options.options.findIndex((option) => option.includes('Above the message box'))))
  await act(async () => fireEvent.press((await screen.findAllByLabelText(/^Bot status/)).at(-1)!))
  sheet.mockRestore()
  expect(labs.statusPlace).toBe('capsule')
})

it('turns reply bubbles off in Settings › Labs, and the chat follows', async () => {
  await open('atlas')
  const inBubbles = () => screen.queryAllByTestId('reply-bubble').length
  await waitFor(() => expect(inBubbles()).toBeGreaterThan(0))
  await act(async () => openSettings(() => {}))
  await act(async () => fireEvent.press((await screen.findAllByText('Labs')).at(-1)!))
  await act(async () => fireEvent(await screen.findByLabelText(/^Reply bubbles/), 'valueChange', false))
  expect(labs.replyBubbles).toBe(false)
  expect(inBubbles()).toBe(0)
})

it('has the reply and its goal in the capsule, which opens the goal', async () => {
  labs.setStatusPlace('capsule')
  await open('ops')
  expect(await screen.findByTestId('status-capsule')).toBeTruthy()
  expect(screen.queryByTestId('status-row')).toBeNull()
  const said = () => screen.getByHintText('Shows or hides the goal')
  expect(said().props.accessibilityLabel).toMatch(/^(Working|Typing).*Goal \d+ of \d+$/)
  expect(said().props.accessibilityState).toMatchObject({ expanded: false })
  await act(async () => fireEvent.press(said()))
  expect(said().props.accessibilityState).toMatchObject({ expanded: true })
  expect(screen.getByLabelText('Stop the goal')).toBeTruthy()
})

it('says in the capsule that a Bot needs you', async () => {
  labs.setStatusPlace('capsule')
  await open('forge')
  await act(async () => fireEvent.press(await screen.findByLabelText('Show what the Bot needs')))
  expect(top()).toBe('Chat')
})

it('ends the chat with the row while the Bot does something, and not while a card waits, unless another place is chosen', async () => {
  await open('ops')
  await waitFor(() => expect(screen.getByTestId('status-row')).toBeTruthy())
  expect(screen.queryByTestId('status-capsule')).toBeNull()
  await act(async () => openChat('forge', 'Forge'))
  await screen.findAllByHintText('Shows routines and details')
  expect(screen.queryAllByLabelText('Needs you')).toHaveLength(0)
  expect(top()).toBe('Chat')
  await waitFor(() => expect(screen.queryByTestId('status-row')).toBeNull())
})

describe('reply shading', () => {
  const openLabs = async () => {
    await act(async () => openSettings(() => {}))
    await act(async () => fireEvent.press((await screen.findAllByText('Labs')).at(-1)!))
  }

  it('is off, says where replies go, and shades a chat’s long replies once it’s on', async () => {
    await open('scribe')
    expect(screen.queryAllByText(/==/)).toHaveLength(0)
    await openLabs()
    expect(await screen.findByText('Sends them and your messages to Vercel AI Gateway.')).toBeTruthy()
    expect(screen.queryByText('Fade')).toBeNull()
    await act(async () => fireEvent(await screen.findByLabelText('Shade long replies'), 'valueChange', true))
    expect(await screen.findByText('Fade')).toBeTruthy()
    // The example, and the chat under the page.
    await waitFor(() => expect(screen.getAllByText(/==/, { includeHiddenElements: true }).length).toBeGreaterThan(1))
    await act(async () => labs.setShades(false))
    expect(screen.queryAllByText(/==/, { includeHiddenElements: true })).toHaveLength(0)
  })

  it('takes a key, tries it, and lets go of it', async () => {
    await render(<App app={app} />)
    labs.setShades(true)
    await openLabs()
    await act(async () => fireEvent.press(await screen.findByText('Remove Key')))
    const field = await screen.findByLabelText('Paste your Vercel AI Gateway key')
    expect(field.props.secureTextEntry).toBe(true)
    await act(async () => fireEvent.changeText(field, 'made-up-key'))
    await act(async () => fireEvent.press(screen.getByText('Save')))
    expect(await screen.findByText('Working')).toBeTruthy()
    expect(screen.queryByText('Get a key')).toBeNull()
  })

  it('knows nothing of the demo’s key once you leave it', () => {
    scoringKeys.saved = { vercel: true, openrouter: true }
    leaveShadeDemo()
    expect([scoringKeys.isDemo, scoringKeys.saved]).toEqual([false, null])
  })
})
