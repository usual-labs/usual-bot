import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { AppState, Keyboard } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import App from '../App'
import { startDemo } from '../src/brain'

const mockMicrophone = { onPCM: null, onLevel: null as ((level: number) => void) | null, seconds: 3, stop: async () => null, close: () => {} }
let mockSay: (words: string) => void = () => {}
let mockLast: string | null = null
jest.mock('../src/phone/microphone', () => ({ PhoneMicrophone: { open: async () => mockMicrophone } }))
jest.mock('../src/phone/onDeviceWords', () => ({
  askToHear: async () => {},
  onDeviceTranscriber: { stream: (_profile: string | null, onWords: (words: string) => void) => ((mockSay = onWords), { push: () => {}, cancel: () => {}, finish: async () => mockLast }), warmUp: () => {}, transcribe: async () => '' }
}))

let app: AppModel
beforeEach(() => {
  app = startDemo()
})
afterEach(() => app.stop())

/** `pageX` moves the finger. */
const finger = (pageX = 0) => ({ nativeEvent: { pageX, pageY: 0 } })
async function openTutor() {
  await render(<App app={app} />)
  await fireEvent.press(await screen.findByLabelText('Snoozed, Folded'))
  await fireEvent.press(await screen.findByText('Tutor'))
  return screen.findByPlaceholderText('Ask Tutor')
}
const said = () => app.active!.thread('tutor').state.items.flatMap(({ content }) => (content.kind === 'user' ? [content.text] : []))
/** iOS says the app is behind something, or gone from the screen. */
const goes = (state: string) => (AppState.addEventListener as jest.Mock).mock.calls.filter(([kind]) => kind === 'change').forEach(([, hear]) => (hear as (state: string) => void)(state))
async function tapMic() {
  await act(async () => fireEvent(screen.getByLabelText('Dictate'), 'responderGrant', finger()))
  await act(async () => fireEvent(screen.getByLabelText('Stop Dictating'), 'responderRelease', finger()))
}

it('puts the keys away for a take, shows its words, and Stop leaves them to change', async () => {
  const box = await openTutor()
  const away = jest.spyOn(Keyboard, 'dismiss')
  await tapMic()
  expect(away).toHaveBeenCalled()
  expect(screen.getByLabelText('Stop to edit. Cancel to discard.')).toBeTruthy()
  await act(async () => mockSay('Explain tides'))
  expect(screen.getByLabelText('Explain tides')).toBeTruthy()
  mockLast = 'Explain tides to me'
  await act(async () => {
    fireEvent(screen.getByLabelText('Stop Dictating'), 'responderGrant', finger())
    fireEvent(screen.getByLabelText('Stop Dictating'), 'responderRelease', finger())
  })
  await waitFor(() => expect(box.props.value).toBe('Explain tides to me'))
  expect(screen.getByLabelText('Dictate')).toBeTruthy()
  expect(said().at(-1)).not.toBe('Explain tides to me')
})

it('stops listening once the app leaves the screen, and keeps the words', async () => {
  const box = await openTutor()
  await tapMic()
  await act(async () => mockSay('Explain tides'))
  mockLast = 'Explain tides'
  // A panel over the app, as when iOS asks something, isn't leaving.
  await act(async () => goes('inactive'))
  expect(screen.getByLabelText('Stop Dictating')).toBeTruthy()
  await act(async () => goes('background'))
  await waitFor(() => expect(screen.getByLabelText('Dictate')).toBeTruthy())
  expect(box.props.value).toBe('Explain tides')
})

it('takes the words back out with ✕, and sends them with Send', async () => {
  const box = await openTutor()
  await fireEvent.changeText(box, 'First')
  await tapMic()
  await act(async () => mockSay('not this'))
  expect(box.props.value).toBe('First not this')
  await fireEvent.press(screen.getByLabelText('Cancel'))
  expect(box.props.value).toBe('First')

  await tapMic()
  mockLast = 'then this'
  await fireEvent.press(screen.getByLabelText('Send'))
  await waitFor(() => expect(said().at(-1)).toBe('First then this'))
  expect(box.props.value).toBe('')
})

it('sends what you held to say, and nothing when you slide away', async () => {
  const box = await openTutor()
  const hold = async (to: number) => {
    await act(async () => fireEvent(screen.getByLabelText('Dictate'), 'responderGrant', finger()))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 380)))
    expect(screen.getByText('Let go to send. Slide away to cancel.')).toBeTruthy()
    expect(screen.queryByLabelText('Send')).toBeNull()
    await act(async () => fireEvent(screen.getByLabelText('Stop Dictating'), 'responderMove', finger(to)))
    if (to > 70) expect(screen.getByText('Let go to cancel')).toBeTruthy()
    await act(async () => fireEvent(screen.getByLabelText('Stop Dictating'), 'responderRelease', finger(to)))
  }
  const before = said().length
  mockLast = 'dropped'
  await hold(120)
  expect(box.props.value).toBe('')
  mockLast = 'spoken'
  await hold(0)
  await waitFor(() => expect(said().at(-1)).toBe('spoken'))
  expect(said()).toHaveLength(before + 1)
})
