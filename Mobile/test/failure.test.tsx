import '../src/phone/globals'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Linking } from 'react-native'
import { failureFromComplete } from '@/model/chat/turnFailure'
import { startDemo } from '../src/brain'
import { Failure } from '../src/cards/Failure'
import { type Place, PlaceContext } from '../src/chat/place'
import { openSheet } from '../src/kit/pages'

jest.mock('../src/kit/pages', () => ({ ...jest.requireActual('../src/kit/pages'), openSheet: jest.fn() }))
const opened = openSheet as jest.Mock
const auth = (kind: 'oauth' | 'api_key') => ({ status: 'error', error: 'HTTP 401', error_surface: { layer: 'auth', code: 'auth', provider: 'anthropic', provider_label: 'Anthropic', auth_kind: kind } })

const app = startDemo()
afterAll(() => app.stop())
beforeEach(() => opened.mockClear())

const show = async (bot: string, payload: unknown) => {
  const gateway = app.active!
  const contact = gateway.contact(bot)!
  const thread = gateway.thread(contact)
  await render(
    <PlaceContext.Provider value={{ gateway, contact, thread } as Place}>
      <Failure failure={failureFromComplete(payload, 1)} />
    </PlaceContext.Provider>
  )
}

it('opens where models are signed in, for a sign-in that ended', async () => {
  await show('forge', auth('oauth'))
  await fireEvent.press(screen.getByText('Sign In Again'))
  expect(opened.mock.calls[0]![0].title).toBe('Models and Keys')
})

it('opens it for a key only where the key is the one Hermes has: another Bot’s is its own copy', async () => {
  const main = app.active!.contacts.find((contact) => contact.id === 'default')
  if (main) {
    await show('default', auth('api_key'))
    await fireEvent.press(screen.getByText('Update Key'))
    expect(opened).toHaveBeenCalledTimes(1)
  }
  opened.mockClear()
  jest.spyOn(Linking, 'openURL').mockResolvedValue()
  await show('forge', auth('api_key'))
  await fireEvent.press(screen.getByText(/^(Try Again|Update Key)$/))
  expect(opened).not.toHaveBeenCalled()
})

it('offers another model where this one can’t go on, and its code with a report', async () => {
  await show('forge', { status: 'error', error: 'HTTP 404: model not found', error_surface: { layer: 'provider', code: 'model_not_found', model: 'claude-haiku-4' } })
  await fireEvent.press(screen.getByText('Switch Model'))
  expect(opened.mock.calls[0]![0].title).toBe('Model')
  expect(screen.getByLabelText('Error code UB-REPLY-MODEL')).toBeTruthy()
  expect(screen.getByText('Report a Problem…')).toBeTruthy()
})
