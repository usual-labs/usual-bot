/** Where a chat opens when its new messages come a moment after it: a notification tapped, an app coming back. */
import '../src/phone/globals'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import type { AppModel } from '@/model/AppModel'
import { newLineItem } from '@/model/chat/readState'
import App from '../App'
import { startDemo } from '../src/brain'
import { openChat } from '../src/navigation'

/** How many rows from the end each list opened (the last is what the Bot is doing), and where on screen that one goes, or `end`. */
const mockOpened: Array<{ up: number; viewPosition: number } | 'end'> = []
jest.mock('@legendapp/list/keyboard', () => {
  const React = require('react')
  const { ScrollView } = require('react-native')
  return {
    KeyboardAwareLegendList: ({ data, renderItem, keyExtractor, onScroll, initialScrollIndex }: { data: object[]; renderItem: (given: object) => unknown; keyExtractor: (row: object) => string; onScroll: () => void; initialScrollIndex?: { index: number; viewPosition: number } }) => {
      React.useState(() => data.length > 0 && mockOpened.push(initialScrollIndex ? { up: data.length - initialScrollIndex.index, viewPosition: initialScrollIndex.viewPosition } : 'end'))
      return React.createElement(ScrollView, { onScroll, testID: 'messages' }, data.map((item, index) => React.createElement(React.Fragment, { key: keyExtractor(item) }, renderItem({ item, index }))))
    },
    useKeyboardChatComposerInset: () => ({ contentInsetEndAdjustment: { value: 0 }, onComposerLayout: () => {} })
  }
})

let app: AppModel
beforeEach(async () => {
  app = startDemo()
  await render(<App app={app} />)
  await screen.findByLabelText(/^Waiting on you/)
  await act(async () => openChat('tutor', 'Tutor'))
  await screen.findByPlaceholderText('Ask Tutor')
})
afterEach(() => app.stop())

/** The chat hears what it was missing: two replies, both newer than when you last read it. */
async function missedTwo() {
  const thread = app.active!.thread('tutor')
  await act(async () => {
    const since = Date.now()
    for (const text of ['The tide turned.', 'And again.']) {
      thread.apply({ type: 'message.start', session_id: 's', payload: {} } as never)
      thread.apply({ type: 'message.complete', session_id: 's', payload: { text } } as never)
    }
    for (const item of thread.state.items.slice(-2)) item.date = since + 1_000
    thread.readBeforeLoad = since
    thread.placeLineAfterLoad('catch_up')
    thread.update()
  })
  return thread
}

it('opens again at the first of them while you’re at the end', async () => {
  mockOpened.length = 0
  const thread = await missedTwo()
  const line = newLineItem(thread.newLine!, thread.readableItems())
  expect(thread.state.items.find(({ id }) => id === line)?.content).toMatchObject({ text: 'The tide turned.' })
  expect(mockOpened).toEqual([{ up: 4, viewPosition: 0.5 }])
  expect(screen.getByText('NEW')).toBeTruthy()
})

it('goes there from further up when you open it again, as from its notification', async () => {
  await fireEvent.scroll(screen.getByTestId('messages'), { nativeEvent: { contentOffset: { x: 0, y: 900 }, contentSize: { width: 390, height: 4_000 }, layoutMeasurement: { width: 390, height: 800 }, contentInset: { top: 0, bottom: 0, left: 0, right: 0 } } })
  mockOpened.length = 0
  await act(async () => openChat('tutor', 'Tutor'))
  expect(mockOpened).toEqual([])
  await missedTwo()
  expect(mockOpened).toEqual([{ up: 4, viewPosition: 0.5 }])
})

it('stays where you are once you’ve gone up', async () => {
  await fireEvent.scroll(screen.getByTestId('messages'), { nativeEvent: { contentOffset: { x: 0, y: 900 }, contentSize: { width: 390, height: 4_000 }, layoutMeasurement: { width: 390, height: 800 }, contentInset: { top: 0, bottom: 0, left: 0, right: 0 } } })
  mockOpened.length = 0
  await missedTwo()
  expect(mockOpened).toEqual([])
  expect(screen.getByText('NEW')).toBeTruthy()
})
