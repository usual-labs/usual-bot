import * as Haptics from 'expo-haptics'
import { createContext, type ReactNode, useContext, useState } from 'react'
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import Animated, { makeMutable, type SharedValue, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'

/** How far the row goes before it resists, and lifting past it replies. The numbers are the SwiftUI app's (`SwipeToReplyLook`). */
const reach = 56
/** The room a time takes at the side, which grows with its words up to a point: out of room, they'd show at the screen's edge. */
const timeRoom = 70
const mostLarge = 1.5
/** A pull to the left let go at this speed, and this far along, is a flick. */
const flick = { speed: 700, reach: 24 }

/** How far the chat is pulled to the left, for all its rows: each message's time shows beside it, as in Messages. */
export const TimesPull = createContext<SharedValue<number>>(makeMutable(0))
/** The Bot's page or the room's details, which a flick to the left opens. */
export const Details = createContext<(() => void) | null>(null)

/** A pull past `limit` goes on at a quarter of the finger's pace. */
function resisted(distance: number, limit: number): number {
  'worklet'
  return distance > limit ? limit + (distance - limit) / 4 : Math.max(0, distance)
}

const tap = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)

/**
 * A message that slides right under the finger, and replies when let go far enough; to the left,
 * the whole chat slides and shows when each was said, and a flick opens the Bot's page. All of it but the reply itself runs on the
 * screen's own thread, so a busy chat doesn't hold the finger up.
 */
export function Swipes({ onReply, time, children }: { onReply: (() => void) | null; time: string | null; children: ReactNode }) {
  const times = useContext(TimesPull)
  const details = useContext(Details)
  const hasDetails = details !== null
  const open = details ?? (() => {})
  const timeWidth = timeRoom * Math.min(Math.max(useWindowDimensions().fontScale, 1), mostLarge)
  const pull = useSharedValue(0)
  const isArmed = useSharedValue(false)
  const isCalm = useReducedMotion()
  const canReply = onReply !== null
  const reply = onReply ?? (() => {})
  /** The arrow is made the first time a row is pulled: nearly none are. */
  const [hasArrow, setHasArrow] = useState(false)

  const pan = usePanGesture({
    testID: 'reply',
    // Past the 10 points a scroll view starts at, so a wide table under the finger scrolls instead.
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
    onDeactivate: ({ canceled, translationX, velocityX }) => {
      'worklet'
      if (canceled) return
      if (isArmed.value) scheduleOnRN(reply)
      else if (hasDetails && velocityX < -flick.speed && translationX < -flick.reach) scheduleOnRN(open)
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
          {children}
          {time !== null && <Time text={time} width={timeWidth} />}
        </Animated.View>
      </View>
    </GestureDetector>
  )
}

/** Past the screen's edge until the chat is pulled. VoiceOver has it in the message's own words. */
function Time({ text, width }: { text: string; width: number }) {
  const theme = useTheme()
  return (
    <View style={[styles.time, { right: -width, width: width - 8 }]} pointerEvents="none" accessibilityElementsHidden>
      <Text numberOfLines={1} maxFontSizeMultiplier={mostLarge} style={{ color: theme.secondary, fontSize: 12, fontVariant: ['tabular-nums'] }}>
        {text}
      </Text>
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
  time: { position: 'absolute', top: 0, bottom: 0, alignItems: 'flex-end', justifyContent: 'center' }
})
