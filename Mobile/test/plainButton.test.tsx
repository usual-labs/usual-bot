import '../src/phone/globals'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { Card } from '../src/cards/Card'

const touch = { persist: () => {}, nativeEvent: { pageX: 0, pageY: 0, locationX: 0, locationY: 0, timestamp: 0, touches: [], changedTouches: [] } }
const opacity = () => StyleSheet.flatten(screen.getByLabelText('Skip').props.style)?.opacity ?? 1

it('dims a card’s cross while it’s held, and not after', async () => {
  await render(<Card title="A question" symbol="questionmark" dismiss={{ label: 'Skip', run: () => {} }} />)
  expect(opacity()).toBe(1)
  await fireEvent(screen.getByLabelText('Skip'), 'responderGrant', touch)
  expect(opacity()).toBe(0.7)
  await fireEvent(screen.getByLabelText('Skip'), 'responderTerminate', touch)
  await new Promise((done) => setTimeout(done, 200))
  await screen.findByLabelText('Skip')
  expect(opacity()).toBe(1)
})
