/** The message box while you hold the mic: how long the note is, how to drop it, and the mic grown under your finger with the lock over it. */
import { Animated, StyleSheet, Text, View } from 'react-native'
import { noteClock, type VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { buttonSize, markOn } from './BoxButtons'
import { awayPoints, type Hold } from './TalkButton'

/** In place of the box's buttons. */
export function HeldRow({ recorder, hold, slide }: { recorder: VoiceNoteRecorder; hold: Hold; slide: Animated.Value }) {
  const theme = useTheme()
  const isAway = hold === 'away'
  const clock = noteClock(recorder.seconds)
  return (
    <View style={styles.row} accessible accessibilityLabel={`Recording a voice note, ${clock}`}>
      <View style={[styles.dot, { backgroundColor: theme.danger, opacity: recorder.phase === 'recording' ? 1 : 0.3 }]} />
      <Text style={{ color: theme.ink, fontSize: 15, fontVariant: ['tabular-nums'] }}>{clock}</Text>
      <Animated.View style={[styles.words, { transform: [{ translateX: Animated.divide(slide, 2) }] }]}>
        {!isAway && <Symbol name="chevron.left" size={12} color={theme.secondary} />}
        <Text style={{ color: isAway ? theme.danger : theme.secondary, fontSize: 15 }} numberOfLines={1}>
          {isAway ? 'Let go to cancel' : 'Slide to cancel'}
        </Text>
      </Animated.View>
    </View>
  )
}

const size = 84

/** Over the box, which it's larger than. */
export function HeldMic({ recorder, hold, slide, accent }: { recorder: VoiceNoteRecorder; hold: Hold; slide: Animated.Value; accent: string }) {
  const theme = useTheme()
  const isAway = hold === 'away'
  const fill = isAway ? theme.danger : accent
  const loud = 1 + Math.min(1, recorder.levels.at(-1) ?? 0) * 0.45
  return (
    <View style={styles.over} pointerEvents="none" accessibilityElementsHidden>
      {!isAway && (
        <View style={[styles.lock, { backgroundColor: theme.floating, borderColor: theme.border }]}>
          <Symbol name="lock.fill" size={15} color={theme.ink} />
          <Symbol name="chevron.up" size={11} color={theme.secondary} />
        </View>
      )}
      <Animated.View style={[styles.mic, { transform: [{ translateX: slide.interpolate({ inputRange: [-awayPoints, 0], outputRange: [-awayPoints, 0], extrapolate: 'clamp' }) }] }]}>
        <View style={[StyleSheet.absoluteFill, styles.round, { backgroundColor: fill, opacity: 0.25, transform: [{ scale: loud }] }]} />
        <View style={[StyleSheet.absoluteFill, styles.round, { backgroundColor: fill }]} />
        <Symbol name={isAway ? 'trash.fill' : 'mic.fill'} size={30} color={isAway ? '#ffffff' : markOn(accent, theme)} />
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  words: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  // Its middle is the mic's: the box is 12 in from the side, and the button 7 in from that.
  over: { position: 'absolute', right: 12 + 7 + buttonSize / 2 - size / 2, bottom: 7 + buttonSize / 2 - size / 2, width: size, alignItems: 'center', gap: 18 },
  lock: { width: 38, height: 62, borderRadius: 19, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', gap: 7 },
  mic: { width: size, height: size, alignItems: 'center', justifyContent: 'center' },
  round: { borderRadius: size / 2 }
})
