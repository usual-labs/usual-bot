/** iOS's text size grows words and not icons: what's beside words has to be placed from the height they have now. */
import '../src/phone/globals'
import { act, render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet, type ViewStyle } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import App from '../App'
import { startDemo } from '../src/brain'
import { openChat } from '../src/navigation'
import { LeadSymbol } from '../src/Symbol'

const { window, screen: whole } = { window: Dimensions.get('window'), screen: Dimensions.get('screen') }
const setTextSize = (fontScale: number) => Dimensions.set({ window: { ...window, fontScale }, screen: { ...whole, fontScale } })

let app: AppModel
beforeEach(() => {
  app = startDemo()
})
afterEach(() => {
  app.stop()
  setTextSize(1)
})

// Extra Small, the default, XXXL and the largest.
it.each([0.823, 1, 1.353, 3.119])('has the message box’s buttons level with its words at %d times the text size', async (scale) => {
  setTextSize(scale)
  await render(<App app={app} />)
  await act(async () => openChat('tutor', 'Tutor'))
  const input = StyleSheet.flatten((await screen.findByTestId('message-box')).props.style) as { lineHeight: number; paddingTop: number; paddingBottom: number }
  const line = input.lineHeight * scale
  const height = input.paddingTop + line + input.paddingBottom
  expect(height).toBeGreaterThanOrEqual(48)
  for (const side of ['message-box-start', 'message-box-end']) {
    const { bottom } = StyleSheet.flatten(screen.getByTestId(side).props.style) as { bottom: number }
    // From the bottom: a button's middle, and the words'.
    expect(bottom + 34 / 2).toBeCloseTo(input.paddingBottom + line / 2)
    expect(bottom + 34 / 2).toBeCloseTo(height / 2)
  }
})

it.each([0.823, 1.353])('has an icon level with the first of several lines at %d times the text size', async (scale) => {
  setTextSize(scale)
  await render(<LeadSymbol name="lock" size={18} line={22} color="#000000" />)
  const { height, justifyContent } = StyleSheet.flatten(screen.root!.props.style as ViewStyle) as ViewStyle
  expect(height).toBeCloseTo(22 * scale)
  expect(justifyContent).toBe('center')
})
