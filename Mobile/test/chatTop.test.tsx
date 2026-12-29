import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { ActionSheetIOS } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import { setUpMessage } from '@/model/screen/setUpAsk'
import App from '../App'
import { startDemo } from '../src/brain'
import { navigation, openChat } from '../src/navigation'

let app: AppModel
beforeEach(() => {
  app = startDemo()
})
afterEach(() => app.stop())

async function open(id: string) {
  await render(<App app={app} />)
  const { name } = app.active!.contact(id)!
  await act(async () => openChat(id, name))
  // The one with the hint: the list under it names the chat too.
  return screen.findByHintText(/^Shows (routines and details|who’s in the room)$/)
}
const press = async (label: string) => act(async () => fireEvent.press((await screen.findAllByLabelText(label)).at(-1)!))
const top = () => navigation.getRootState()!.routes.at(-1)!.name

it('has a Bot’s computer, its browser and a call over its chat, and no menu', async () => {
  await open('forge')
  for (const label of ['Forge’s Computer', 'Forge’s Browser', 'Voice Call']) expect(screen.getByLabelText(label)).toBeTruthy()
  await press('Forge’s Browser')
  expect(top()).toBe('Browser')
})

it('has only the name over a room', async () => {
  await open('room:launch')
  expect(screen.queryByLabelText('Voice Call')).toBeNull()
})

it.each([
  ['forge', 'Find in this chat'],
  ['room:launch', 'Find in this room']
])('opens Find when the name over %s is held', async (id, field) => {
  const name = await open(id)
  await act(async () => fireEvent(name, 'longPress'))
  expect(await screen.findByLabelText(field)).toBeTruthy()
  expect(top()).toBe('Chat')
})

it('asks a Bot about a computer that isn’t set up, in its own box', async () => {
  await open('scribe')
  const text = () => app.active!.drafts.text('scribe')
  await press('Scribe’s Computer')
  await waitFor(() => expect(text()).toBe(setUpMessage('computer')))
  expect(top()).toBe('Chat')
  await press('Scribe’s Browser')
  await waitFor(() => expect(text()).toBe(`${setUpMessage('computer')}\n\n${setUpMessage('browser')}`))
  expect(top()).toBe('Chat')
})

// iOS scrolls the chat to its top on a tap at the bar's end, unless it's on a button of iOS's own.
it('has its buttons in the bar’s title, not at its end', async () => {
  await open('forge')
  let slot = screen.getByLabelText('Voice Call').parent
  while (slot && !/HeaderSubview/.test(String(slot.type))) slot = slot.parent
  expect(slot?.props.type).toMatch(/^(title|center)$/)
})

it('exports a chat from the ⋯ of its page, which leaves the computer and the browser to the chat', async () => {
  const name = await open('forge')
  await act(async () => fireEvent.press(name))
  await screen.findByLabelText('More about Forge')
  for (const row of ['Find in Chat', 'Go To', 'Copy Link', 'Computer', 'Browser']) expect(screen.queryByText(row)).toBeNull()
  const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((_, choose) => choose(0))
  await act(async () => fireEvent.press(await screen.findByLabelText('More about Forge')))
  expect(sheet.mock.calls[0]![0].options[0]).toBe('Export Chat')
  await waitFor(() => expect(top()).toBe('Sheet'))
})
