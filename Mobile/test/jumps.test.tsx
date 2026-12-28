import { act, render } from '@testing-library/react-native'
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native'
import { onWatch } from '@/model/watch/watch'
import { useScrollWatch } from '../src/watch/useScrollWatch'

type Watch = ReturnType<typeof useScrollWatch>

async function opened() {
  let list!: Watch
  function List() {
    list = useScrollWatch('chat', 'tutor')
    return null
  }
  await render(<List />)
  const seen: Record<string, unknown>[] = []
  const stop = onWatch((entry) => seen.push(entry as unknown as Record<string, unknown>))
  const to = (y: number) => list.handlers.onScroll({ nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 390, height: 4_000 } } } as NativeSyntheticEvent<NativeScrollEvent>)
  to(3_000)
  return { list, to, stop, jumps: () => seen.filter((entry) => JSON.stringify(entry).includes('chat.jumped')), all: () => JSON.stringify(seen) }
}

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

test('a chat that drops in one go after a send is noted', async () => {
  const chat = await opened()
  chat.list.expectMove('end')
  for (const y of [3_020, 3_050, 3_081]) chat.to(y)
  expect(chat.jumps()).toHaveLength(0)
  chat.to(2_796)
  expect(chat.jumps()).toHaveLength(1)
  expect(JSON.stringify(chat.jumps())).toContain('-285')
  chat.stop()
})

test('gliding to the end, or going to a message far up, is no jump', async () => {
  const chat = await opened()
  chat.list.expectMove('end')
  for (const y of [2_975, 2_940, 2_900, 2_870]) chat.to(y)
  chat.list.expectMove()
  chat.to(400)
  expect(chat.jumps()).toHaveLength(0)
  chat.stop()
})

test('a move in one go counts from where the list was', async () => {
  const chat = await opened()
  chat.list.expectMove('end')
  chat.to(3_200)
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400)
  })
  expect(chat.all()).toContain('"points":200')
  chat.stop()
})
