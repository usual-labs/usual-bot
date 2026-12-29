import { ReplyTaps } from '../src/chat/taps'

const chat = () => {
  const taps = new ReplyTaps()
  return (replies: number, isRunning: boolean, load = 0) => taps.update({ load, replies, isRunning })
}

it('taps for a turn’s first message, and at its end when more came', () => {
  const now = chat()
  expect([now(3, false), now(3, true), now(4, true), now(5, true), now(6, true), now(6, false), now(6, false)]).toEqual([false, false, true, false, false, true, false])
})

it('taps once for a turn of one message', () => {
  const now = chat()
  expect([now(3, true), now(4, true), now(4, false)]).toEqual([false, true, false])
})

it('taps for a message with no turn running, and not for a chat loaded again', () => {
  const now = chat()
  expect([now(3, false), now(4, false), now(9, false, 1), now(10, false, 1)]).toEqual([false, true, false, true])
})
