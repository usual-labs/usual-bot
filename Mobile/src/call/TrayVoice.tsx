/**
 * Port of UsualUI/Call/CallTrayParts.swift's `TrayVoice`, newest at the right: your loudness as bars,
 * the Bot's voice as bars, dots while quiet or thinking, grey ones when muted or failed, and a sweep
 * while it connects.
 */
import { useEffect, useRef, useState } from 'react'
import { StyleSheet, useColorScheme, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import { barCount, barPitch, barWidth, trayBarHeight, voiceLook, voiceTints } from '@/features/voice/trayLook'
import type { CallSession } from '@/model/voice/callSession'
import { useTheme } from '../theme'

export function TrayVoice({ session, contact }: { session: CallSession; contact: { id: string; tint?: string } }) {
  const isCalm = useReducedMotion()
  const isDark = useColorScheme() === 'dark'
  const theme = useTheme()
  const [width, setWidth] = useState(0)
  const [step, setStep] = useState(0)
  const look = voiceLook(session)
  const levels = session.call?.levels
  // Your loudness, newest last: one bar each time the call hears a level.
  const heard = useRef<number[]>([])
  const seen = useRef(levels)
  if (seen.current !== levels) {
    seen.current = levels
    heard.current = [...heard.current, look === 'listening' ? (levels?.at(-1) ?? 0) : 0].slice(-80)
  }
  const moves = look === 'speaking' && !isCalm
  useEffect(() => {
    if (!moves) return
    const timer = setInterval(() => setStep(Math.floor((Date.now() / 1000) * 12)), 83)
    return () => clearInterval(timer)
  }, [moves])
  const tint = voiceTints(contact.id, contact.tint)[isDark ? 'dark' : 'light']
  const color = look === 'muted' || look === 'flat' ? theme.secondary : tint
  return (
    <View style={styles.voice} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      {look === 'connecting'
        ? width > 0 && <Sweep width={width} tint={tint} isCalm={isCalm} />
        : Array.from({ length: barCount(width) }, (_, index) => {
            const age = barCount(width) - 1 - index
            return <View key={index} style={{ width: barWidth, borderRadius: barWidth / 2, height: trayBarHeight(look, age, { heard: heard.current, step, still: isCalm }), backgroundColor: color }} />
          })}
    </View>
  )
}

function Sweep({ width, tint, isCalm }: { width: number; tint: string; isCalm: boolean }) {
  const theme = useTheme()
  const long = Math.min(96, width)
  const along = useSharedValue(0)
  useEffect(() => {
    if (!isCalm) along.value = withRepeat(withTiming(1, { duration: 1_200, easing: Easing.linear }), -1)
  }, [along, isCalm])
  const place = useAnimatedStyle(() => ({ transform: [{ translateX: isCalm ? (width - long) / 2 : along.value * (width + long) - long }] }))
  return (
    <View style={[styles.track, { backgroundColor: theme.border }]}>
      <Animated.View style={[styles.sweep, { width: long, backgroundColor: tint }, place]} />
    </View>
  )
}

const styles = StyleSheet.create({
  voice: { height: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: barPitch - barWidth, overflow: 'hidden' },
  track: { alignSelf: 'center', width: '100%', height: 3, borderRadius: 1.5, overflow: 'hidden' },
  sweep: { height: 3, borderRadius: 1.5 }
})
