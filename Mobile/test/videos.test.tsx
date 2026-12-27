import '../src/phone/globals'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { AppState } from 'react-native'
import type { VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'
import { attached } from '../src/composer/attached'
import { AttachedFiles } from '../src/composer/AttachedFiles'
import { PreparingVideos } from '../src/composer/preparing'
import { fits, hd, longestSeconds, sd, stepFor, tooLong } from '../src/composer/videoPlan'

const chat = 50 * 1024 * 1024
const room = 15_000_000

/** Made smaller: each waits to be told how it went. */
const mockExports: Array<{ id: string; source: string; step: { longSide: number }; done: (bytes: number) => void; fail: (code: string) => void }> = []
const mockStopped = jest.fn()
let mockSeconds = 90
jest.mock('../modules/phone-parts', () => ({
  native: {
    addListener: () => {},
    videoOf: async () => ({ seconds: mockSeconds, width: 1, height: 1, picture: 'still.jpg' }),
    exportVideo: (id: string, source: string, step: { longSide: number }) =>
      new Promise((resolve, reject) => mockExports.push({ id, source, step, done: (bytes) => resolve({ uri: `made-${mockExports.length}.mp4`, name: 'Video.mp4', bytes }), fail: (code) => reject(Object.assign(new Error(code), { code })) })),
    stopVideo: async (id: string) => {
      mockStopped(id)
      mockExports.find((one) => one.id === id)?.fail('stopped')
    }
  },
  MarkupView: null
}))

const settle = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve()
}
const fresh = async () => {
  mockExports.length = 0
  mockSeconds = 90
  for (const { id } of attached.of('forge')) attached.remove('forge', new Set([id]))
  return new PreparingVideos()
}
const place = { chat: 'forge', fileLimit: chat }

describe('how small', () => {
  it('goes at the first step it fits in', () => {
    expect(stepFor(90, chat)).toBe(hd)
    expect(stepFor(4 * 60, chat)).toBe(sd)
    expect(stepFor(20 * 60, chat)).toBeNull()
    expect(stepFor(30, room)).toBe(hd)
    expect(stepFor(70, room)).toBe(sd)
    expect(stepFor(90, chat, hd)).toBe(sd)
    expect(stepFor(90, chat, sd)).toBeNull()
  })

  it('says how much fits', () => {
    expect(longestSeconds(chat)).toBeGreaterThan(4.5 * 60)
    expect(tooLong(chat)).toBe('That video is too long to send. About 4 minutes fits.')
    expect(tooLong(room)).toBe('That video is too long to send. About 1 minute fits.')
    expect(tooLong(10_000_000, true)).toBe('That video is too long to send with what’s attached. About 50 seconds fits.')
    expect(fits(47)).toBe('About 40 seconds fits.')
  })
})

it('makes them one at a time, and each joins the files when it’s ready', async () => {
  const videos = await fresh()
  videos.add('Video 1', place, async () => 'one.mov')
  videos.add('Video 2', place, async () => 'two.mov')
  expect(videos.of('forge').map(({ phase }) => phase)).toEqual(['loading', 'loading'])
  await settle()
  expect(videos.of('forge').map(({ phase }) => phase)).toEqual(['preparing', 'waiting'])
  expect(mockExports.map(({ source }) => source)).toEqual(['one.mov'])
  mockExports[0]!.done(1000)
  await settle()
  expect(attached.of('forge').map(({ name }) => name)).toEqual(['Video 1.mp4'])
  expect(videos.ready.get(attached.of('forge')[0]!.id)).toEqual({ picture: 'still.jpg', seconds: 90 })
  expect(mockExports.map(({ source }) => source)).toEqual(['one.mov', 'two.mov'])
})

it('one that came out too large is tried smaller, then said to be too long', async () => {
  const videos = await fresh()
  videos.add('Video', place, async () => 'one.mov')
  await settle()
  mockExports[0]!.done(chat + 1)
  await settle()
  expect(mockExports.map(({ step }) => step.longSide)).toEqual([1280, 960])
  mockExports[1]!.done(chat + 1)
  await settle()
  expect(videos.of('forge')).toEqual([])
  expect(videos.problem('forge')).toBe('That video is too long to send. About 4 minutes fits.')
})

it('one taken off stops, and the next starts', async () => {
  const videos = await fresh()
  videos.add('Video 1', place, async () => 'one.mov')
  videos.add('Video 2', place, async () => 'two.mov')
  await settle()
  const { id } = videos.of('forge')[0]!
  videos.remove(id)
  await settle()
  expect(mockStopped).toHaveBeenCalledWith(id)
  expect(videos.problem('forge')).toBeNull()
  expect(attached.of('forge')).toEqual([])
  expect(mockExports.at(-1)!.source).toBe('two.mov')
})

it('one that stopped as the app left the screen starts again once it’s back', async () => {
  const videos = await fresh()
  let back = (_: string) => {}
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, hear) => {
    back = hear as never
    return { remove: () => {} } as never
  })
  videos.add('Video', place, async () => 'one.mov')
  await settle()
  AppState.currentState = 'background'
  mockExports[0]!.fail('interrupted')
  await settle()
  expect(mockExports).toHaveLength(1)
  AppState.currentState = 'active'
  back('active')
  await settle()
  mockExports[1]!.done(1000)
  await settle()
  expect(attached.of('forge')).toHaveLength(1)
})

it('a clip iOS can’t read, or a message with no room, says so', async () => {
  const videos = await fresh()
  videos.add('Video', place, async () => 'one.mov')
  await settle()
  mockExports[0]!.fail('cant_convert')
  await settle()
  expect(videos.problem('forge')).toBe('That video can’t be sent. Usual Bot can’t convert it.')
  videos.add('Video', { ...place, messageLimit: 1000 }, async () => 'two.mov')
  expect(videos.problem('forge')).toMatch(/^There’s no room left/)
})

it('its tile says how far along it is, and has a way off', async () => {
  const video = { id: 'v', name: 'Video 1', phase: 'preparing' as const, share: 0.4, seconds: 90, picture: null }
  await render(<AttachedFiles files={[]} preparing={[video, { ...video, id: 'w', name: 'Video 2', phase: 'waiting' }]} isSending={false} notes={{} as VoiceNoteRecorder} actions={{ remove: () => {}, openPaste: () => {}, markUp: () => {} }} />)
  expect(screen.getByLabelText('Video 1, 1:30, preparing, 40 percent')).toBeTruthy()
  expect(screen.getByText('Waiting')).toBeTruthy()
  await fireEvent.press(screen.getByLabelText('Remove Video 2'))
})
