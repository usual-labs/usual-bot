/**
 * Closes the keyboard when you tap what's behind it. A list does that by itself only where nothing takes
 * the tap, and in a chat nearly everything does: a message takes it for touch and hold. What you tapped
 * still does its own thing.
 */
import { useMemo, useRef } from 'react'
import type { GestureResponderEvent } from 'react-native'
import { KeyboardController } from 'react-native-keyboard-controller'

/** Longer is a hold, which opens a message's sheet (`chat/hold.ts`). */
const holdMs = 350
/** Further is a scroll or a swipe. */
const slipPoints = 10
/** A list that moved this shortly before was still moving: the tap stops it. */
const movingMs = 100

/** A finger on the list, from when it came down until it's up. */
export class TapAway {
  private down: { x: number; y: number; at: number } | null = null
  private movedAt = -Infinity

  moved(now: number) {
    this.movedAt = now
  }

  start(x: number, y: number, at: number, fingers: number, now: number) {
    this.down = fingers === 1 && now - this.movedAt > movingMs ? { x, y, at } : null
  }

  cancel() {
    this.down = null
  }

  /** The finger is up: whether that was a tap. */
  end(x: number, y: number, at: number): boolean {
    const down = this.down
    this.down = null
    return down !== null && at - down.at < holdMs && Math.hypot(x - down.x, y - down.y) < slipPoints
  }
}

/** A field in the list, such as the one for telling a helper something: a tap there is for typing. */
const isField = (target: unknown) => typeof (target as { isFocused?: unknown } | null)?.isFocused === 'function'

/** `touches` go on the list. Call `moved` as it scrolls. */
export function useTapAway() {
  const tap = useRef<TapAway | null>(null)
  tap.current ??= new TapAway()
  return useMemo(() => {
    const finger = tap.current!
    return {
      moved: () => finger.moved(performance.now()),
      touches: {
        onTouchStart: ({ nativeEvent: { pageX, pageY, timestamp, touches } }: GestureResponderEvent) => finger.start(pageX, pageY, timestamp, touches.length, performance.now()),
        onTouchCancel: () => finger.cancel(),
        onTouchEnd: ({ nativeEvent: { pageX, pageY, timestamp }, target }: GestureResponderEvent) => {
          if (finger.end(pageX, pageY, timestamp) && KeyboardController.isVisible() && !isField(target)) void KeyboardController.dismiss()
        }
      }
    }
  }, [])
}
