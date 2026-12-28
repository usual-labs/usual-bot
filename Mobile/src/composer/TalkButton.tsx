import * as Haptics from 'expo-haptics'
import { useRef } from 'react'
import { type GestureResponderEvent, StyleSheet, View } from 'react-native'
import { watch } from '@/model/watch/watch'
import { Dictation } from '@/model/voice/dictation'
import { Ring } from '../kit/more'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { markOn } from './BoxButtons'

/** A press shorter than this is a tap. */
const holdMs = 350
/** Slid this far from where the finger landed, letting go drops it. */
const awayPoints = 70

export type Hold = 'none' | 'talking' | 'away'

/**
 * Tap to dictate and tap again to stop; hold to talk, let go to send, slide away to drop it. It
 * listens from the first touch, so the start of what you say isn't lost to finding out which it is.
 */
export function TalkButton({ isListening, hold, accent, secondsLeft, onStart, onTap, onStop, onSend, onCancel, onHold }: { isListening: boolean; hold: Hold; accent: string; /** Before it stops by itself, near the end. */ secondsLeft: number | null; onStart: () => boolean; /** The press that started it was a tap: it listens until Stop. */ onTap: () => void; onStop: () => void; onSend: () => void; onCancel: () => void; onHold: (hold: Hold) => void }) {
  const theme = useTheme()
  const touch = useRef({ x: 0, y: 0, at: 0, began: false, isAway: false, timer: null as ReturnType<typeof setTimeout> | null })

  const press = ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
    const now = touch.current
    now.began = false
    if (isListening || !onStart()) return
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    Object.assign(now, { x: pageX, y: pageY, at: Date.now(), began: true, isAway: false })
    now.timer = setTimeout(() => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
      onHold('talking')
    }, holdMs)
  }
  const move = ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
    const now = touch.current
    if (!now.began || Date.now() - now.at < holdMs) return
    const isAway = Math.hypot(pageX - now.x, pageY - now.y) > awayPoints
    if (isAway === now.isAway) return
    now.isAway = isAway
    void Haptics.selectionAsync()
    onHold(isAway ? 'away' : 'talking')
  }
  const letGo = (isTaken: boolean) => {
    const now = touch.current
    if (now.timer) clearTimeout(now.timer)
    now.timer = null
    if (!now.began) return isTaken ? undefined : onStop()
    now.began = false
    const held = Date.now() - now.at
    if (!isTaken && held < holdMs) return onTap()
    watch('talk.let_go', { held_ms: held, away: now.isAway, taken: isTaken })
    onHold('none')
    if (now.isAway || isTaken) onCancel()
    else onSend()
  }

  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={isListening ? 'Stop Dictating' : 'Dictate'}
      accessibilityHint={isListening ? undefined : 'Hold to talk and send'}
      onAccessibilityTap={() => (isListening ? onStop() : void onStart())}
      hitSlop={6}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={press}
      onResponderMove={move}
      onResponderRelease={() => letGo(false)}
      onResponderTerminate={() => letGo(true)}
      // Held, it's Send already: letting go is what it says.
      style={[styles.button, hold !== 'none' ? { backgroundColor: hold === 'away' ? theme.danger : accent } : isListening && { backgroundColor: theme.chip }]}
    >
      {hold !== 'none' ? <Symbol name={hold === 'away' ? 'xmark' : 'arrow.up'} size={16} color={hold === 'away' ? '#ffffff' : markOn(accent, theme)} /> : <Symbol name={isListening ? 'stop.fill' : 'mic'} size={isListening ? 13 : 20} color={theme.ink} />}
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
