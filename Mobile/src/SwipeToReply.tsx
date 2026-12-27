import * as Haptics from 'expo-haptics'
import { type ReactNode, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import Animated, { type SharedValue, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { Symbol } from './Symbol'
import { useTheme } from './theme'

/** How far the row goes before it resists, and lifting past it replies. The numbers are the SwiftUI app's (`SwipeToReplyLook`). */
const reach = 56

/** A pull past `reach` goes on at a quarter of the finger's pace. */
function resisted(distance: number): number {
  'worklet'
  return distance > reach ? reach + (distance - reach) / 4 : Math.max(0, distance)
}

const tap = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)

/**
 * A message that slides right under the finger, and replies when let go far enough. All of it but
 * the reply itself runs on the screen's own thread, so a busy chat doesn't hold the finger up.
 */
export function SwipeToReply({ onReply, children }: { onReply: () => void; children: ReactNode }) {
  const pull = useSharedValue(0)
  const isArmed = useSharedValue(false)
  const isCalm = useReducedMotion()
  /** The arrow is made the first time a row is pulled: nearly none are. */
  const [hasArrow, setHasArrow] = useState(false)

  const pan = usePanGesture({
    testID: 'reply',
    // Past the 10 points a scroll view starts at, so a wide table under the finger scrolls instead.
    activeOffsetX: 14,
    failOffsetX: -10,
    failOffsetY: [-10, 10],
    // The screen's edge is for going back.
    hitSlop: { left: -16 },
    onActivate: () => {
      'worklet'
      scheduleOnRN(setHasArrow, true)
    },
    onUpdate: ({ translationX }) => {
      'worklet'
      pull.value = resisted(translationX)
      const arms = translationX >= reach
      if (arms && !isArmed.value) scheduleOnRN(tap)
      isArmed.value = arms
    },
    onDeactivate: ({ canceled }) => {
      'worklet'
      if (isArmed.value && !canceled) scheduleOnRN(onReply)
    },
    onFinalize: () => {
      'worklet'
      isArmed.value = false
      if (pull.value !== 0) pull.value = isCalm ? withTiming(0, { duration: 150 }) : withSpring(0, { duration: 300, dampingRatio: 0.8 })
    }
  })
  const slid = useAnimatedStyle(() => ({ transform: [{ translateX: pull.value }] }))

  return (
    <GestureDetector gesture={pan}>
      <View>
        {hasArrow && <Arrow pull={pull} isArmed={isArmed} />}
        <Animated.View style={slid}>{children}</Animated.View>
      </View>
    </GestureDetector>
  )
}

/** Where the message was: it slides off it. */
function Arrow({ pull, isArmed }: { pull: SharedValue<number>; isArmed: SharedValue<boolean> }) {
  const theme = useTheme()
  const shown = useAnimatedStyle(() => {
    const progress = Math.max(0, Math.min(1, pull.value / reach))
    return { opacity: isArmed.value ? 1 : progress * 0.6, transform: [{ translateX: pull.value / 2 - 16 }, { scale: 0.6 + 0.4 * progress }] }
  })
  return (
    <Animated.View style={[styles.arrow, shown]} pointerEvents="none" accessibilityElementsHidden>
      <Symbol name="arrowshape.turn.up.left" size={20} color={theme.ink} />
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  arrow: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 32, alignItems: 'center', justifyContent: 'center' }
})
