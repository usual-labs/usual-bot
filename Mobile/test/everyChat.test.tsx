import '../src/phone/globals'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { chatPreferences } from '@/features/settings/chatPreferences'
import App from '../App'
import { startDemo } from '../src/brain'
import { openChat } from '../src/navigation'

it.each([false, true])('draws every chat and room of the demo (Advanced: %s)', async (isAdvanced) => {
  const app = startDemo()
  chatPreferences.set('advancedView', isAdvanced)
  await render(<App app={app} />)
  await screen.findByLabelText(/^Waiting on you/)
  const gateway = app.active!
  for (const { id, name } of gateway.contacts) {
    await act(async () => openChat(id, name))
    expect(await screen.findByPlaceholderText(/^(Ask|Reply|Answer|Tell)/)).toBeTruthy()
    // And going to its newest message.
    await act(async () => openChat(id, name, (gateway.existingThread(id) ?? gateway.room(id))?.state.items.at(-1)?.id))
  }
  // A message the gateway lost in a restart shows until you let it go.
  const thread = gateway.existingThread('scribe')!
  await act(async () => openChat('scribe', 'Scribe'))
  await act(async () => {
    thread.lostTurns = [{ id: 'lost', text: 'Tidy the launch notes.', generation: null }]
    thread.update()
  })
  expect(await screen.findByText('Lost in a gateway restart')).toBeTruthy()
  await fireEvent.press(screen.getByText('Discard'))
  expect(screen.queryByText('Lost in a gateway restart')).toBeNull()
  app.stop()
}, 60_000)
