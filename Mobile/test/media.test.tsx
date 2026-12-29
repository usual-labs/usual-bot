import '../src/phone/globals'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { File } from 'expo-file-system'
import { FileView } from '../src/files/FileView'
import { type FileSource, Files } from '../src/files/source'

const mockSound = jest.fn()
const mockVideo = jest.fn()
jest.mock('../modules/phone-parts', () => ({ native: { soundOf: (...given: unknown[]) => mockSound(...given), videoOf: (...given: unknown[]) => mockVideo(...given) } }))

const files: FileSource = { gatewayId: 'one', isDemo: false, isOnline: true, profile: 'forge', sessionId: null, openPicture: () => {}, openPile: () => {} }
/** What the chat has on this phone already, so nothing is asked of a gateway. */
const show = async (path: string, view: Parameters<typeof FileView>[0]) => {
  await render(
    <Files.Provider value={{ ...files, sentImages: new Map([[path, new File(path) as unknown as Blob]]) }}>
      <FileView {...view} />
    </Files.Provider>
  )
  await act(async () => {})
}

it('a voice memo has its length and its words before it’s played', async () => {
  mockSound.mockResolvedValue({ seconds: 72.4, levels: [0.2, 1] })
  await show('/tmp/memo.ogg', { path: '/tmp/memo.ogg', voice: true, transcript: 'The disk is full.' })
  expect(screen.getByText('1:12')).toBeTruthy()
  expect(screen.getByLabelText('Play voice memo')).toBeEnabled()
  expect(screen.queryByText('memo.ogg')).toBeNull()
  await fireEvent.press(screen.getByText('Show Transcript'))
  expect(screen.getByText('The disk is full.')).toBeTruthy()
  await fireEvent.press(screen.getByLabelText('Playback speed 1×'))
  expect(screen.getByLabelText('Playback speed 1.5×')).toBeTruthy()
})

it('a sound this iPhone can’t play says so, and can still be shared', async () => {
  mockSound.mockResolvedValue(null)
  await show('/tmp/song.weba', { path: '/tmp/song.weba', voice: true })
  expect(screen.getByLabelText('Can’t play voice memo')).toBeDisabled()
  expect(screen.getByText(/^Usual Bot can’t play this file/)).toBeTruthy()
})

it('a video shows its length, then plays in its place', async () => {
  mockVideo.mockResolvedValue({ seconds: 3725, width: 1080, height: 1920, picture: 'file:///frame.jpg' })
  await show('/tmp/screen.mp4', { path: '/tmp/screen.mp4' })
  expect(screen.getByText('1:02:05')).toBeTruthy()
  await fireEvent.press(screen.getByLabelText('Play video screen.mp4, 1:02:05'))
  expect(screen.queryByLabelText(/^Play video/)).toBeNull()
  expect(screen.getByText('screen.mp4')).toBeTruthy()
})
