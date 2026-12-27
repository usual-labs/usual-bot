import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect'
import * as Haptics from 'expo-haptics'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useModel } from '@/model/observable'
import { useTheme } from '../theme'
import { trials } from './trials'

export const minutes = (ms: number) => {
  const all = Math.floor(ms / 1000)
  return `${Math.floor(all / 60)}:${String(all % 60).padStart(2, '0')}`
}

/** While a trial runs, on every screen: which one, for how long, and a button for "something's wrong now". */
export function TrialBar({ onOpen }: { onOpen: () => void }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const { running } = useModel(trials)
  const [now, setNow] = useState(Date.now)
  const [isMarked, setMarked] = useState(false)
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  if (!running) return null
  const trial = trials.trial(running.trial)
  const mark = () => {
    trials.mark()
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    setMarked(true)
    setTimeout(() => setMarked(false), 1200)
  }
  return (
    <View style={[styles.place, { top: insets.top + 44 }]} pointerEvents="box-none">
      <GlassView style={[styles.bar, !isLiquidGlassAvailable() && { backgroundColor: theme.floating, borderColor: theme.border, borderWidth: 1 }]}>
        <Pressable onPress={onOpen} accessibilityRole="button" accessibilityHint="Opens the trial" style={styles.words}>
          <Text numberOfLines={1} style={{ color: theme.ink, fontSize: 14, fontWeight: '600' }}>
            Trial {trial?.number} · {minutes(Math.max(0, now - running.started))}
          </Text>
        </Pressable>
        <Pressable onPress={mark} accessibilityRole="button" accessibilityLabel="Mark this moment" accessibilityHint="Notes in the log that something was wrong now" hitSlop={8} style={styles.mark}>
          <Text style={{ color: isMarked ? theme.online : theme.accent, fontSize: 14, fontWeight: '700' }}>{isMarked ? 'Marked' : 'Mark'}</Text>
        </Pressable>
      </GlassView>
    </View>
  )
}

const styles = StyleSheet.create({
  place: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', borderRadius: 18, overflow: 'hidden', minHeight: 36, paddingLeft: 14 },
  words: { minHeight: 36, justifyContent: 'center' },
  mark: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 14 }
})
