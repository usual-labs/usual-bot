import '../src/phone/globals'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'
import { onWatch, type WatchLine } from '@/model/watch/watch'
import { Boundary } from '../src/kit/Boundary'

/** Whether the view fails as it draws. */
let fails = () => false
function Table() {
  if (fails()) throw new TypeError('Cannot read property ‘ticks’ of undefined')
  return <Text>Drawn</Text>
}

let lines: WatchLine[] = []
let stop = () => {}
beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {})
  lines = []
  stop = onWatch((line) => lines.push(line))
})
afterEach(() => {
  stop()
  jest.restoreAllMocks()
})

it('draws again by itself what failed once', async () => {
  fails = () => !lines.some(({ event }) => event === 'problem.not_shown')
  await render(<Boundary what="message"><Table /></Boundary>)
  expect(await screen.findByText('Drawn')).toBeTruthy()
  expect(lines.filter(({ event }) => event === 'problem.not_shown').map(({ fields }) => fields)).toEqual([expect.objectContaining({ what: 'message', where: expect.stringMatching(/^Table/), again: false })])
})

it('says a message couldn’t be shown, and leaves the others', async () => {
  fails = () => true
  await render(<><Boundary what="message"><Table /></Boundary><Text>Next</Text></>)
  expect(await screen.findByText('This message couldn’t be shown.')).toBeTruthy()
  expect(screen.getByText('Next')).toBeTruthy()
})

it('offers to try a page again', async () => {
  fails = () => true
  await render(<Boundary what="page"><Table /></Boundary>)
  const button = await screen.findByText('Try Again')
  fails = () => false
  await fireEvent.press(button)
  expect(await screen.findByText('Drawn')).toBeTruthy()
})
