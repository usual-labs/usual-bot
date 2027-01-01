import * as Haptics from 'expo-haptics'
import { createContext, type ReactNode, useContext, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import Animated, { makeMutable, type SharedValue, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { MessageSwipe } from './Sideways'

/** How far the row goes before it resists, and lifting past it replies. The numbers are the SwiftUI app's (`SwipeToReplyLook`). */
const reach = 56
/** The room a time takes at the side. */
const timeWidth = 70

/** How far the chat is pulled to the left, for all its rows: each message's time shows beside it, as in Messages. */
export const TimesPull = createContext<SharedValue<number>>(makeMutable(0))

/** A pull past `limit` goes on at a quarter of the finger's pace. */
function resisted(distance: number, limit: number): number {
  'worklet'
  return distance > limit ? limit + (distance - limit) / 4 : Math.max(0, distance)
}

const tap = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)

/**
 * A message that slides right under the finger, and replies when let go far enough; to the left,
 * the whole chat slides and shows when each was said. All of it but the reply itself runs on the
 * screen's own thread, so a busy chat doesn't hold the finger up.
 */
export function Swipes({ onReply, time, children }: { onReply: (() => void) | null; time: string | null; children: ReactNode }) {
  const times = useContext(TimesPull)
  const pull = useSharedValue(0)
  const isArmed = useSharedValue(false)
  const isCalm = useReducedMotion()
  const canReply = onReply !== null
  const reply = onReply ?? (() => {})
  /** The arrow is made the first time a row is pulled: nearly none are. */
  const [hasArrow, setHasArrow] = useState(false)

  const pan = usePanGesture({
    testID: 'reply',
    // What scrolls sideways under the finger goes first (`Sideways`).
    activeOffsetX: canReply ? [-16, 14] : [-16, 10_000],
    failOffsetY: [-10, 10],
    // The screen's edge is for going back.
    hitSlop: { left: -16 },
    onActivate: () => {
      'worklet'
      if (canReply) scheduleOnRN(setHasArrow, true)
    },
    onUpdate: ({ translationX }) => {
      'worklet'
      if (translationX < 0) times.value = resisted(-translationX, timeWidth)
      else if (times.value !== 0) times.value = 0
      if (!canReply) return
      pull.value = resisted(translationX, reach)
      const arms = translationX >= reach
      if (arms && !isArmed.value) scheduleOnRN(tap)
      isArmed.value = arms
    },
    onDeactivate: ({ canceled }) => {
      'worklet'
      if (!canceled && isArmed.value) scheduleOnRN(reply)
    },
    onFinalize: () => {
      'worklet'
      isArmed.value = false
      const back = () => {
        'worklet'
        return isCalm ? withTiming(0, { duration: 150 }) : withSpring(0, { duration: 300, dampingRatio: 0.8 })
      }
      if (pull.value !== 0) pull.value = back()
      if (times.value !== 0) times.value = back()
    }
  })
  const slid = useAnimatedStyle(() => ({ transform: [{ translateX: pull.value - times.value }] }))

  return (
    <GestureDetector gesture={pan}>
      <View>
        {hasArrow && <Arrow pull={pull} isArmed={isArmed} />}
        <Animated.View style={slid}>
          <MessageSwipe.Provider value={pan}>{children}</MessageSwipe.Provider>
          {time !== null && <Time text={time} />}
        </Animated.View>
      </View>
    </GestureDetector>
  )
}

/** Past the screen's edge until the chat is pulled. VoiceOver has it in the message's own words. */
function Time({ text }: { text: string }) {
  const theme = useTheme()
  return (
    <View style={styles.time} pointerEvents="none" accessibilityElementsHidden>
      <Text style={{ color: theme.secondary, fontSize: 12, fontVariant: ['tabular-nums'] }}>{text}</Text>
    </View>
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
  arrow: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 32, alignItems: 'center', justifyContent: 'center' },
  time: { position: 'absolute', right: -timeWidth, top: 0, bottom: 0, width: timeWidth - 8, alignItems: 'flex-end', justifyContent: 'center' }
})
