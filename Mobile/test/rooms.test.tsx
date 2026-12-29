import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { AppModel } from '@/model/AppModel'
import App from '../App'
import { startDemo } from '../src/brain'
import { chatOnScreen, openChat } from '../src/navigation'

let app: AppModel
beforeEach(async () => {
  app = startDemo()
  await render(<App app={app} />)
  await screen.findByText('Forge')
})
afterEach(() => app.stop())

it('opens a Bot’s profile from its name over the chat', async () => {
  await act(async () => openChat('forge', 'Forge'))
  await fireEvent.press(await screen.findByLabelText(/^Forge(\.|$)/))
  expect(await screen.findByText('Routines')).toBeTruthy()
})

it('shows a room’s Bots and who answers, saves its settings, and opens a Bot’s chat', async () => {
  const room = app.active!.sidebarContacts.find((contact) => contact.kind === 'room')!
  await act(async () => openChat(room.id, room.name))
  await fireEvent.press(await screen.findByLabelText(new RegExp(`^${room.name}(\\.|$)`)))
  const members = room.memberIds.map((id) => app.active!.contact(id)!)
  expect(await screen.findByText(`${members.length} Bots`)).toBeTruthy()
  await fireEvent.press(screen.getByText('Room Settings'))
  await fireEvent.changeText(await screen.findByLabelText('Purpose'), 'Ship the release')
  await fireEvent.press(screen.getByText('Save'))
  expect(await screen.findByLabelText('Purpose: Ship the release')).toBeTruthy()
  await fireEvent.press(screen.getAllByText(members[0]!.name).at(-1)!)
  await waitFor(() => expect(chatOnScreen()).toBe(members[0]!.id))
})
