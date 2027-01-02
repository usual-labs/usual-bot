import '../src/phone/globals'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { AppState, Keyboard } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import App from '../App'
import { startDemo } from '../src/brain'
import { openChat } from '../src/navigation'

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
  await act(async () => fireEvent(screen.getByLabelText('Dictate'), 'responderRelease', finger()))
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

/** Holds the mic past a tap, then moves and lets go. */
async function hold(to: { pageX?: number; pageY?: number }, letsGo = true) {
  const at = { nativeEvent: { pageX: 0, pageY: 0, ...to } }
  await act(async () => fireEvent(screen.getByLabelText('Dictate'), 'responderGrant', finger()))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 330)))
  expect(screen.getByText('Slide to cancel')).toBeTruthy()
  expect(screen.queryByLabelText('Send')).toBeNull()
  await act(async () => fireEvent(screen.getByLabelText('Dictate'), 'responderMove', at))
  if (letsGo) await act(async () => fireEvent(screen.getByLabelText('Dictate'), 'responderRelease', at))
}
const recorded = { size: 4, type: 'audio/mp4', arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer }

it('sends a voice note when you let go of the mic, and leaves what you were typing', async () => {
  mockMicrophone.stop = async () => recorded as never
  const box = await openTutor()
  await fireEvent.changeText(box, 'Half a thought')
  const before = said().length
  await hold({})
  await waitFor(() => expect(said()).toHaveLength(before + 1))
  expect(said().at(-1)).toContain('Voice note.m4a')
  expect(said().at(-1)).not.toContain('Half a thought')
  expect(box.props.value).toBe('Half a thought')
})

it('drops a voice note you slide away, and keeps one you slide back', async () => {
  mockMicrophone.stop = async () => recorded as never
  await openTutor()
  const before = said().length
  await hold({ pageX: -120 }, false)
  expect(screen.getByText('Let go to cancel')).toBeTruthy()
  await act(async () => fireEvent(screen.getByLabelText('Dictate'), 'responderRelease', finger(-120)))
  expect(screen.queryByText('Let go to cancel')).toBeNull()
  await hold({ pageX: -120 }, false)
  await act(async () => fireEvent(screen.getByLabelText('Dictate'), 'responderMove', finger(-20)))
  expect(screen.getByText('Slide to cancel')).toBeTruthy()
  await act(async () => fireEvent(screen.getByLabelText('Dictate'), 'responderRelease', finger(-20)))
  await waitFor(() => expect(said()).toHaveLength(before + 1))
})

it('goes on recording once you slide up, until Stop puts it in the box or Send sends it', async () => {
  mockMicrophone.stop = async () => recorded as never
  await openTutor()
  const before = said().length
  await hold({ pageY: -90 }, false)
  expect(screen.getByLabelText('Discard voice note')).toBeTruthy()
  await fireEvent.press(screen.getByLabelText('Send voice note'))
  await waitFor(() => expect(said()).toHaveLength(before + 1))

  await hold({ pageY: -90 }, false)
  await fireEvent.press(screen.getByLabelText('Stop recording'))
  expect(await screen.findByLabelText(/^Voice note, 0:03/)).toBeTruthy()
  expect(said()).toHaveLength(before + 1)
  // A tap still dictates, with the note waiting.
  await tapMic()
  expect(screen.getByLabelText('Stop Dictating')).toBeTruthy()
})

it('sends a voice note in a room too, where it shows as one', async () => {
  mockMicrophone.stop = async () => recorded as never
  await render(<App app={app} />)
  const room = app.active!.sidebarContacts.find((contact) => contact.kind === 'room')!
  await act(async () => openChat(room.id, room.name))
  await screen.findByLabelText('Dictate')
  const players = () => screen.queryAllByLabelText(/voice memo$/).length
  const before = players()
  await hold({})
  await waitFor(() => expect(players()).toBeGreaterThan(before))
  expect(screen.queryByText('Voice note.m4a')).toBeNull()
})
