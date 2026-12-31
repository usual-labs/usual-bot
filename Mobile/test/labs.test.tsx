import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { ActionSheetIOS } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import { labs } from '@/model/settings/labs'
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
