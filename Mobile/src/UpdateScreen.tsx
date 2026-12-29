/** A new version is here (`updates.ts`): use it now, or later. */
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Image } from 'expo-image'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, useColorScheme, View } from 'react-native'
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { safeWords, watch } from '@/model/watch/watch'
import { mainPicture } from './avatars'
import type { Screens } from './screens'
import { useTheme } from './theme'
import { changeOver, putOffUpdate, useIsGoingBack, useNewScreens } from './updates'

const faceSize = 176

export function UpdateScreen({ navigation }: NativeStackScreenProps<Screens, 'Update'>) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const id = useNewScreens()
  const isGoingBack = useIsGoingBack()
  const [state, setState] = useState<'asks' | 'updating' | 'failed'>('asks')
  const isUpdating = state === 'updating'
  const update = () => {
    setState('updating')
    changeOver(theme).catch((error: unknown) => {
      watch('problem.update', { words: safeWords(error) })
      setState('failed')
    })
  }
  const later = () => {
    putOffUpdate(id)
    navigation.goBack()
  }
  return (
    <View style={[styles.screen, { backgroundColor: theme.pane, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
      <ScrollView contentContainerStyle={styles.page} alwaysBounceVertical={false}>
        <Text style={[styles.title, { color: theme.ink }]} accessibilityRole="header">
          Update Usual Bot
        </Text>
        <Text style={[styles.line, { color: state === 'failed' ? theme.danger : theme.secondary }]} accessibilityLiveRegion="polite">
          {state === 'failed' ? 'That didn’t work. Close Usual Bot and open it again to get the new version.' : isGoingBack ? 'The newest version has a problem, so the one before it is coming back. Use it now, or get it the next time Usual Bot starts.' : 'A new version is ready. Use it now, or get it the next time Usual Bot starts.'}
        </Text>
        <View style={styles.middle}>
          <Face />
        </View>
      </ScrollView>
      <View style={styles.buttons}>
        <Pressable onPress={later} disabled={isUpdating} accessibilityRole="button" accessibilityState={{ disabled: isUpdating }} style={({ pressed }) => [styles.button, { backgroundColor: theme.selection, opacity: isUpdating ? 0.4 : pressed ? 0.7 : 1 }]}>
          <Text style={[styles.words, { color: theme.ink }]}>Not Now</Text>
        </Pressable>
        <Pressable onPress={update} disabled={isUpdating} accessibilityRole="button" accessibilityState={{ disabled: isUpdating, busy: isUpdating }} style={({ pressed }) => [styles.button, styles.wide, { backgroundColor: theme.ink, opacity: pressed || isUpdating ? 0.7 : 1 }]}>
          <Text style={[styles.words, { color: theme.pane }]}>{isUpdating ? 'Updating…' : 'Update'}</Text>
        </Pressable>
      </View>
    </View>
  )
}

/** The app icon's face, nodding along. */
function Face() {
  const theme = useTheme()
  const isDark = useColorScheme() === 'dark'
  const isCalm = useReducedMotion()
  const nod = useSharedValue(0)
  useEffect(() => {
    if (isCalm) return
    nod.value = withRepeat(withTiming(1, { duration: 1400 }), -1, true)
    return () => cancelAnimation(nod)
  }, [isCalm, nod])
  const moves = useAnimatedStyle(() => ({ transform: [{ translateY: 3 * nod.value }, { rotate: `${-3 + 6 * nod.value}deg` }] }))
  return (
    <View style={[styles.face, { backgroundColor: isDark ? '#ffffff' : theme.bubble }]} accessible={false}>
      <Animated.View style={[styles.fill, !isCalm && moves]}>
        <Image source={mainPicture} style={[styles.fill, styles.art]} contentFit="contain" />
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  page: { flexGrow: 1, paddingTop: 88, paddingHorizontal: 32, gap: 10 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '600', textAlign: 'center' },
  line: { fontSize: 16, lineHeight: 24, textAlign: 'center' },
  middle: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 32 },
  face: { width: faceSize, height: faceSize, borderRadius: faceSize / 2, overflow: 'hidden' },
  fill: { width: '100%', height: '100%' },
  // All of the hair inside the circle, as she moves; only her foot runs off it.
  art: { transform: [{ translateX: 0.03 * faceSize }, { translateY: 0.1 * faceSize }, { scale: 0.86 }] },
  buttons: { flexDirection: 'row', gap: 10, paddingHorizontal: 30 },
  button: { minHeight: 50, borderRadius: 25, paddingHorizontal: 20, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  wide: { flex: 1 },
  words: { fontSize: 17, fontWeight: '600', textAlign: 'center' }
})
