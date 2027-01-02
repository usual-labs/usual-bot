/** The photo library's ticks and the message box's tiles are one thing. */
import '../src/phone/globals'

const mockTaken: Array<{ id: string; done: () => void; fail: () => void }> = []
jest.mock('../modules/phone-parts', () => ({
  native: { addListener: () => {}, takePicked: (id: string) => new Promise((resolve, reject) => mockTaken.push({ id, done: () => resolve({ uri: `${id}.jpeg`, name: id, bytes: 1 }), fail: () => reject(new Error('iCloud')) })), videoOf: async () => null },
  MarkupView: null,
  PhotoGrid: null
}))
const mockSaid = jest.fn()
jest.mock('../src/kit/dialogs', () => ({ sayProblem: (...given: unknown[]) => mockSaid(...given) }))

import { attached } from '../src/composer/attached'
import { photoPicks } from '../src/composer/photoPicks'
import { videos } from '../src/composer/preparing'

const room = { chat: 'forge', fileLimit: 50_000_000 }
const photo = (id: string) => ({ id, isVideo: false })
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const names = () => attached.of('forge').map(({ name }) => name)
beforeEach(() => {
  mockTaken.length = 0
  photoPicks.choose(room, [])
})

it('adds photos in the order you tick them, and an untick takes one off', async () => {
  photoPicks.choose(room, [photo('a')])
  photoPicks.choose(room, [photo('a'), photo('b')])
  expect(photoPicks.isLoading('forge')).toBe(true)
  expect(photoPicks.of('forge')).toEqual(['a', 'b'])
  await settle()
  // One at a time, so a quick one can't overtake.
  expect(mockTaken.map(({ id }) => id)).toEqual(['a'])
  mockTaken[0]!.done()
  await settle()
  mockTaken[1]!.done()
  await settle()
  expect(names()).toEqual(['Photo 1.jpg', 'Photo 2.jpg'])
  expect(photoPicks.isLoading('forge')).toBe(false)
  photoPicks.choose(room, [photo('b')])
  expect(names()).toEqual(['Photo 2.jpg'])
})

it('leaves a photo out that you untick while it’s still coming', async () => {
  photoPicks.choose(room, [photo('a')])
  await settle()
  photoPicks.choose(room, [])
  mockTaken[0]!.done()
  await settle()
  expect(names()).toEqual([])
})

it('has no tick for one taken off the box or sent, and keeps it for one you marked up', async () => {
  photoPicks.choose(room, [photo('a')])
  await settle()
  mockTaken[0]!.done()
  await settle()
  const [file] = attached.of('forge')
  attached.replace('forge', file!.id, { ...file!, id: 'marked', asset: undefined })
  expect(photoPicks.of('forge')).toEqual(['a'])
  attached.remove('forge', new Set(['marked']))
  expect(photoPicks.of('forge')).toEqual([])
})

it('loses the tick of one the phone couldn’t get, and says so', async () => {
  photoPicks.choose(room, [photo('a'), { id: 'v', isVideo: true }])
  expect(videos.of('forge').map(({ asset }) => asset)).toEqual(['v'])
  await settle()
  for (const one of mockTaken) one.fail()
  await settle()
  expect(mockSaid).toHaveBeenCalledTimes(1)
  expect(photoPicks.of('forge')).toEqual([])
  expect(videos.problem('forge')).toBe('Couldn’t get the video from Photos. Try adding it again.')
})
