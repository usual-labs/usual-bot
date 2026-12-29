/** Dictation with the phone's own ears: what the recognition says, and what goes in the message box. */
import '../src/phone/globals'

type Heard = { token: number; words: string; ended: boolean; closes?: boolean; domain: null; code: null }
const mockEars = { hear: jest.fn((_language: string, _onDevice: boolean, _token: number) => true), finishHearing: jest.fn(), tell: (_heard: Heard) => {} }
jest.mock('../modules/call-sound', () => ({
  native: { hear: (...given: [string, boolean, number]) => mockEars.hear(...given), finishHearing: () => mockEars.finishHearing(), addListener: (_: string, tell: (heard: Heard) => void) => ((mockEars.tell = tell), { remove: () => {} }) }
}))

import { onDeviceTranscriber } from '../src/phone/onDeviceWords'

function take() {
  let said = ''
  const stream = onDeviceTranscriber.stream(null, (words) => (said = words))
  stream.push(new Uint8Array() as never)
  const hear = (words: string, more: Partial<Heard> = {}) => mockEars.tell({ token: mockEars.hear.mock.calls.at(-1)![2], words, ended: false, domain: null, code: null, ...more })
  return { stream, hear, said: () => said }
}

it('keeps what you said before a pause: the recognition starts over with the next sentence', () => {
  const { hear, said } = take()
  hear('Remind me')
  hear('Remind me to call Ada', { closes: true })
  hear('Tomorrow')
  expect(said()).toBe('Remind me to call Ada Tomorrow')
  hear('Tomorrow at nine')
  expect(said()).toBe('Remind me to call Ada Tomorrow at nine')
})

it('does in a build that doesn’t say a sentence is done', () => {
  const { hear, said } = take()
  hear('Remind me to call Ada')
  hear('Also')
  hear('Also buy milk')
  expect(said()).toBe('Remind me to call Ada Also buy milk')
})

it('goes on after a recognition that ended by itself, and ends with the last words', async () => {
  const { stream, hear, said } = take()
  hear('One', { closes: true })
  hear('Two', { closes: true })
  hear('Two', { ended: true, closes: true })
  hear('Three')
  expect(said()).toBe('One Two Three')
  const last = stream.finish()
  hear('Three four', { ended: true, closes: true })
  expect(await last).toBe('One Two Three four')
})
