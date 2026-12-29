/** Tapping a chat closes the keyboard, wherever the finger is, and nothing else a finger does there does. */
import '../src/phone/globals'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { KeyboardController } from 'react-native-keyboard-controller'
import type { AppModel } from '@/model/AppModel'
import App from '../App'
import { startDemo } from '../src/brain'
import { TapAway } from '../src/kit/tapAway'

describe('a tap', () => {
  const finger = new TapAway()
  const tap = ({ to = 0, ms = 80, fingers = 1, now = 10_000 } = {}) => {
    finger.start(100, 100, 5_000, fingers, now)
    return finger.end(100, 100 + to, 5_000 + ms)
  }

  it('is short and stays where it was', () => {
    expect(tap()).toBe(true)
    expect(tap({ to: 4 })).toBe(true)
  })

  it('isn’t a hold, a swipe, a pinch, or the one that stops a moving list', () => {
    expect(tap({ ms: 400 })).toBe(false)
    expect(tap({ to: 40 })).toBe(false)
    expect(tap({ fingers: 2 })).toBe(false)
    finger.moved(9_950)
    expect(tap()).toBe(false)
    expect(tap({ now: 10_200 })).toBe(true)
  })

  it('isn’t one a swipe took over', () => {
    finger.start(100, 100, 5_000, 1, 10_000)
    finger.cancel()
    expect(finger.end(100, 100, 5_050)).toBe(false)
  })
})

describe('in a chat', () => {
  let app: AppModel
  beforeEach(() => {
    app = startDemo()
  })
  afterEach(() => app.stop())

  it('on a message closes the keyboard, and only while it’s up', async () => {
    await render(<App app={app} />)
    await fireEvent.press(await screen.findByText('Forge'))
    await screen.findByPlaceholderText('Answer the card above')
    const messages = screen.getByTestId('messages')
    const dismiss = jest.mocked(KeyboardController.dismiss)
    const at = (timestamp: number) => ({ nativeEvent: { pageX: 100, pageY: 100, timestamp, touches: [{}] }, target: {} })
    const tap = async (target = {}) => {
      await fireEvent(messages, 'touchStart', at(5_000))
      await fireEvent(messages, 'touchEnd', { ...at(5_060), target })
    }
    await tap()
    expect(dismiss).not.toHaveBeenCalled()
    jest.mocked(KeyboardController.isVisible).mockReturnValue(true)
    await tap()
    expect(dismiss).toHaveBeenCalledTimes(1)
    // A field in the chat, for typing in.
    await tap({ isFocused: () => false })
    expect(dismiss).toHaveBeenCalledTimes(1)
  })
})
