/** Dictation with TinyASR (Settings › Labs): which model, its download, and its words. */
import '../src/phone/globals'

let mockLanguage = 'en-GB'
jest.mock('../src/phone/device', () => ({ deviceLanguage: () => mockLanguage }))
jest.mock('../modules/tiny-ears', () => {
  const mockTiny = {
    kept: new Set<string>(),
    fetched: [] as string[],
    failing: false,
    tell: {} as Record<string, (event: never) => void>,
    last: '[]' as string | Error,
    opened: [] as unknown[][],
    closed: 0
  }
  const native = {
    addListener: (name: string, tell: (event: never) => void) => ((mockTiny.tell[name] = tell), { remove: () => {} }),
    has: (names: string[]) => names.every((name) => mockTiny.kept.has(name)),
    fetch: async (name: string) => {
      if (mockTiny.failing) throw new Error('offline')
      mockTiny.fetched.push(name)
      mockTiny.kept.add(name)
    },
    stopFetching: () => {},
    keepOnly: async (names: string[]) => mockTiny.kept.forEach((name) => !names.includes(name) && mockTiny.kept.delete(name)),
    open: (...given: unknown[]) => mockTiny.opened.push(given),
    push: () => {},
    finish: async () => {
      if (mockTiny.last instanceof Error) throw mockTiny.last
      return mockTiny.last
    },
    close: () => mockTiny.closed++
  }
  return { native, mockTiny }
})

import { tinyEars, tinyTranscriber } from '../src/phone/tinyEars'
import { tinyModel } from '../src/phone/tinyModels'
import { TinyWords } from '../src/phone/tinyWords'

const { mockTiny } = jest.requireMock('../modules/tiny-ears')
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const words = (...texts: string[]) => texts.map((text) => ({ text, start: 0, end: 1 }))
afterEach(() => {
  mockLanguage = 'en-GB'
  mockTiny.failing = false
  tinyEars.turn(false)
})

it('picks the model that knows the language, and calls it what the model does', () => {
  const picked = (locale: string) => {
    const found = tinyModel(locale)
    return found && [found.model.file, found.language]
  }
  expect(picked('en-GB')).toEqual(['en-es-it-pt.tzf', 'en'])
  expect(picked('pt_BR')).toEqual(['en-es-it-pt.tzf', 'pt'])
  expect(picked('bn-IN')).toEqual(['bn.tzf', 'bn'])
  expect(picked('nb-NO')).toEqual(['nl-sv-no-da-is-af.tzf', 'nb'])
  expect(picked('zh-Hant-TW')).toEqual(['zh.tzf', 'zh'])
  expect(picked('fil-PH')).toBeNull()
})

it('is ready once it’s downloaded, gets another language’s when the phone changes, and leaves nothing when it’s off', async () => {
  expect(tinyEars.isReady).toBe(false)
  tinyEars.turn(true)
  expect(tinyEars.share).toBe(0)
  await settle()
  expect(tinyEars.isReady).toBe(true)
  expect(mockTiny.fetched).toEqual(['silero_vad.onnx', 'en-es-it-pt.tzf'])
  mockLanguage = 'de-DE'
  expect(tinyEars.isReady).toBe(false)
  await tinyEars.fetch()
  expect([...mockTiny.kept]).toEqual(['silero_vad.onnx', 'fr-de.tzf'])
  tinyEars.turn(false)
  await settle()
  expect(mockTiny.kept.size).toBe(0)
})

it('says when it didn’t download, and tries again', async () => {
  mockTiny.failing = true
  tinyEars.turn(true)
  await settle()
  expect(tinyEars.problem).toBe('It didn’t download. Check your connection.')
  mockTiny.failing = false
  await tinyEars.fetch()
  expect(tinyEars.problem).toBeNull()
  expect(tinyEars.isReady).toBe(true)
})

it('keeps what’s final, changes what isn’t, and drops the dots nobody said', () => {
  const heard = new TinyWords()
  heard.take(JSON.stringify([{ type: 'partial', open: words('Move', 'Thursday.'), tail: [] }]))
  heard.take(JSON.stringify([{ type: 'eou', at: 1, p: 0.2 }, { type: 'partial', open: words('Move', 'it...'), tail: [] }]))
  expect(heard.text).toBe('Move it')
  heard.take(JSON.stringify([{ type: 'commit', words: words('Move', 'it.') }, { type: 'partial', open: words('Then'), tail: words('call') }]))
  expect(heard.text).toBe('Move it. Then call')
  const chinese = new TinyWords()
  chinese.take(JSON.stringify([{ type: 'commit', words: [{ text: '你' }, { text: '好', join: true }] }]))
  expect(chinese.text).toBe('你好')
})

it('hears a take live, gives its last words, and says so when it couldn’t start', async () => {
  tinyEars.turn(true)
  await settle()
  let said = ''
  const stream = tinyTranscriber.stream(null, (text) => (said = text))
  const [token, ...rest] = mockTiny.opened.at(-1)!
  expect(rest).toEqual(['en-es-it-pt.tzf', 'silero_vad.onnx', 'en'])
  mockTiny.tell.onWords!({ token, events: JSON.stringify([{ type: 'partial', open: words('Hello'), tail: [] }]) } as never)
  expect(said).toBe('Hello')
  mockTiny.last = JSON.stringify([{ type: 'commit', words: words('Hello', 'there.') }])
  expect(await stream.finish()).toBe('Hello there.')
  expect(mockTiny.closed).toBe(1)

  mockTiny.last = new Error('corrupt')
  await expect(tinyTranscriber.stream(null, () => {}).finish()).rejects.toThrow('TinyASR didn’t start. Turn it off and on again in Settings › Labs.')
})
