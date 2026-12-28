import { Keyboard } from 'react-native'
import { AfterSend } from '../src/chat/afterSend'

const setup = () => {
  const steps: string[] = []
  jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => void steps.push('keyboard'))
  const chat = new AfterSend()
  const now = { isDrawn: false, there: () => {} }
  const send = ({ isUp = false, closesKeyboard = true } = {}) =>
    chat.sent({
      closesKeyboard,
      isDrawn: () => now.isDrawn,
      toEnd: isUp
        ? () => {
            steps.push('end')
            return new Promise<void>((resolve) => (now.there = resolve))
          }
        : null
    })
  return { steps, now, send }
}
const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms)

beforeEach(() => jest.useFakeTimers())
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test('further up: your message is measured, then the chat goes to it, then the keyboard closes', async () => {
  const { steps, now, send } = setup()
  void send({ isUp: true })
  await pass(100)
  expect(steps).toEqual([])
  now.isDrawn = true
  await pass(40)
  expect(steps).toEqual(['end'])
  await pass(300)
  expect(steps).toEqual(['end'])
  now.there()
  await pass(40)
  expect(steps).toEqual(['end', 'keyboard'])
})

test('at the end the list follows by itself, and the keyboard waits only for your message', async () => {
  const { steps, now, send } = setup()
  void send()
  await pass(100)
  expect(steps).toEqual([])
  now.isDrawn = true
  await pass(60)
  expect(steps).toEqual(['keyboard'])
})

test('the keyboard closes even when nothing comes in and the list never says it’s there', async () => {
  const { steps, send } = setup()
  void send({ isUp: true })
  await pass(1_000)
  expect(steps).toEqual(['end', 'keyboard'])
})

test('two quick sends close it once, and one that keeps the keyboard leaves it', async () => {
  const { steps, now, send } = setup()
  void send()
  await pass(20)
  void send()
  now.isDrawn = true
  await pass(1_000)
  expect(steps).toEqual(['keyboard'])
  void send({ closesKeyboard: false })
  await pass(1_000)
  expect(steps).toEqual(['keyboard'])
})
