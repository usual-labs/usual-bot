import * as Haptics from 'expo-haptics'
import { useRef } from 'react'
import { type Animated, type GestureResponderEvent, StyleSheet, View } from 'react-native'
import { watch } from '@/model/watch/watch'
import { Dictation } from '@/model/voice/dictation'
import { Ring } from '../kit/more'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'

/** A press shorter than this is a tap. */
const holdMs = 300
/** Slid this far to the left, letting go drops the note; this far up, it goes on without your finger. */
export const awayPoints = 100
const lockPoints = 70

/** A voice note's finger: on the mic, slid away, or gone, with the note going on until Stop or Send. */
export type Hold = 'none' | 'held' | 'away' | 'locked'

export interface HeldNote {
  start: () => void
  drop: () => void
  send: () => void
}

/**
 * Tap to dictate and tap again to stop; hold to record a voice note, as in Telegram. A note records from the
 * first touch, so the start of what you say isn't lost to finding out which it is.
 */
export function TalkButton({ isListening, isHeld, note, slide, secondsLeft, onStart, onTap, onStop, onHold }: { isListening: boolean; /** The larger mic is drawn in its place. */ isHeld: boolean; /** None: holding is a tap. */ note: HeldNote | null; /** How far left the finger is. */ slide: Animated.Value; /** Before it stops by itself, near the end. */ secondsLeft: number | null; onStart: () => boolean; onTap: () => void; onStop: () => void; onHold: (hold: Hold) => void }) {
  const theme = useTheme()
  const touch = useRef({ x: 0, y: 0, at: 0, note: null as HeldNote | null, stops: false, hold: 'none' as Hold, timer: null as ReturnType<typeof setTimeout> | null })

  const turn = (hold: Hold) => {
    touch.current.hold = hold
    onHold(hold)
  }
  const press = ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
    const now = touch.current
    Object.assign(now, { x: pageX, y: pageY, at: Date.now(), note: null, stops: isListening, hold: 'none' })
    if (isListening) return
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    if (!note) return
    now.note = note
    slide.setValue(0)
    turn('none')
    note.start()
    now.timer = setTimeout(() => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
      turn('held')
    }, holdMs)
  }
  const move = ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
    const now = touch.current
    if (now.hold !== 'held' && now.hold !== 'away') return
    const left = Math.min(0, pageX - now.x)
    slide.setValue(left)
    if (now.hold === 'held' && now.y - pageY > lockPoints && left > -awayPoints / 2) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
      return turn('locked')
    }
    const next = left < -awayPoints ? 'away' : 'held'
    if (next === now.hold) return
    void Haptics.selectionAsync()
    turn(next)
  }
  const letGo = (isTaken: boolean) => {
    const now = touch.current
    if (now.timer) clearTimeout(now.timer)
    now.timer = null
    if (now.stops) return isTaken ? undefined : onStop()
    if (now.hold === 'locked') return
    if (now.hold === 'none') {
      now.note?.drop()
      if (!isTaken && onStart()) onTap()
      return
    }
    const isAway = now.hold === 'away'
    watch('note.let_go', { held_ms: Date.now() - now.at, away: isAway, taken: isTaken })
    turn('none')
    if (isAway || isTaken) now.note?.drop()
    else now.note?.send()
  }

  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={isListening ? 'Stop Dictating' : 'Dictate'}
      accessibilityHint={isListening || !note ? undefined : 'Hold to record a voice note'}
      accessibilityActions={isListening || !note ? undefined : [{ name: 'note', label: 'Record Voice Note' }]}
      onAccessibilityAction={() => {
        note?.start()
        onHold('locked')
      }}
      onAccessibilityTap={() => (isListening ? onStop() : void onStart())}
      hitSlop={6}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={press}
      onResponderMove={move}
      onResponderRelease={() => letGo(false)}
      onResponderTerminate={() => letGo(true)}
      style={[styles.button, isListening && { backgroundColor: theme.chip }, isHeld && { opacity: 0 }]}
    >
      <Symbol name={isListening ? 'stop.fill' : 'mic'} size={isListening ? 13 : 20} color={theme.ink} />
      {secondsLeft !== null && (
        <View style={styles.left} pointerEvents="none">
          <Ring share={secondsLeft / Dictation.countdown} size={40} width={2} under="transparent" />
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  button: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  left: { position: 'absolute', left: -3, top: -3 }
})
