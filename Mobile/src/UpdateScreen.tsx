/**
 * A new version is here (`updates.ts`): use it now, or later. When it brings a newer plugin, the same screen is
 * there as the app starts again, while Hermes gets it (`updateWait.ts`). One that needs an install is in TestFlight
 * (`testFlight.ts`), and the screen takes you there.
 */
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { type Scene, startingAgain, updateSteps, updateTimes, updateWait } from '@/model/checkup/updateWait'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { safeWords, watch } from '@/model/watch/watch'
import { Her, herSize } from './Her'
import type { Screens } from './screens'
import { testFlight } from './testFlight'
import { useTheme } from './theme'
import { changeOver, putOffUpdate, useIsGoingBack, useNewScreens } from './updates'

type Props = NativeStackScreenProps<Screens, 'Update'>

export function UpdateScreen(props: Props) {
  const [waits] = useState(() => updateWait.isOpen)
  const id = useNewScreens()
  // As it was on opening: what's asked doesn't change under your finger.
  const [isInstall] = useState(() => id === null && testFlight.newer !== null)
  return waits ? <Waits {...props} /> : isInstall ? <AsksToInstall {...props} /> : <Asks {...props} />
}

function AsksToInstall({ navigation }: Props) {
  const [hasFailed, setFailed] = useState(false)
  const leave = () => {
    testFlight.putOff()
    navigation.goBack()
  }
  const open = () =>
    void testFlight.open().then(leave, (error: unknown) => {
      watch('problem.testflight', { words: safeWords(error) })
      setFailed(true)
    })
  return (
    <Full scene={hasFailed ? 'failed' : 'waiting'} from="waiting" title="Update Usual Bot" line={hasFailed ? 'TestFlight didn’t open. Install it from the App Store, then try again.' : 'A new version is ready. This one installs from TestFlight.'} isProblem={hasFailed}>
      <Choice title="Not Now" onPress={leave} />
      <Choice title={hasFailed ? 'Try Again' : 'Open TestFlight'} isMain onPress={open} />
    </Full>
  )
}

function Asks({ navigation }: Props) {
  const app = useApp()
  const theme = useTheme()
  const id = useNewScreens()
  const isGoingBack = useIsGoingBack()
  const isCalm = useReducedMotion()
  const [state, setState] = useState<'asks' | 'updating' | 'failed'>('asks')
  const update = () => {
    setState('updating')
    // She catches it first, and is still holding it as the app starts again.
    setTimeout(() => {
      changeOver(app, theme).catch((error: unknown) => {
        watch('problem.update', { words: safeWords(error) })
        setState('failed')
      })
    }, isCalm ? 0 : updateTimes.caughtMs)
  }
  const later = () => {
    putOffUpdate(id)
    navigation.goBack()
  }
  if (state === 'updating') return <Full scene="parcel" from="waiting" title={startingAgain.title} line={startingAgain.line} />
  const asks = isGoingBack ? 'The newest version has a problem, so the one before it is coming back. Use it now, or get it the next time Usual Bot starts.' : 'A new version is ready. Use it now, or get it the next time Usual Bot starts.'
  return (
    <Full scene={state === 'failed' ? 'failed' : 'waiting'} from="waiting" title="Update Usual Bot" line={state === 'failed' ? 'That didn’t work. Close Usual Bot and open it again to get the new version.' : asks} isProblem={state === 'failed'}>
      <Choice title="Not Now" onPress={later} />
      <Choice title="Update" isMain onPress={update} />
    </Full>
  )
}

function Waits({ navigation }: Props) {
  const { step, problem } = useModel(updateWait)
  const last = useRef(step ?? 'done')
  if (step !== null) last.current = step
  const isOver = step === null
  useEffect(() => {
    if (isOver && navigation.isFocused()) navigation.goBack()
  }, [isOver, navigation])
  // A notification's chat opened over it.
  useEffect(() => () => updateWait.leave(), [])
  const { scene, title, line } = updateSteps[last.current]
  return (
    <Full scene={scene} from="parcel" title={title} line={problem ?? line} isProblem={problem !== null}>
      {step !== null && <Choice title="Go to Chats" onPress={() => updateWait.leave()} />}
      {step === 'failed' && <Choice title="Try Again" isMain onPress={() => updateWait.tryAgain()} />}
    </Full>
  )
}

/** She's in the middle of the screen, where the picture that stands in for the app as it starts again has her too. */
function Full({ scene, from, title, line, isProblem = false, children }: { scene: Scene; from: 'waiting' | 'parcel'; title: string; line: string; isProblem?: boolean; children?: ReactNode }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  // Text this large, or Hermes's own words this long, needs the room: she goes under it.
  const isLarge = useWindowDimensions().fontScale > 1.2 || (isProblem && line.length > 90)
  const her = <Her scene={scene} from={from} size={herSize} />
  return (
    <View style={[styles.screen, { backgroundColor: theme.pane, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
      {!isLarge && (
        <View style={styles.middle} pointerEvents="none">
          {her}
        </View>
      )}
      <ScrollView contentContainerStyle={styles.page} alwaysBounceVertical={false}>
        <Text style={[styles.title, { color: theme.ink }]} accessibilityRole="header">
          {title}
        </Text>
        <Text style={[styles.line, { color: isProblem ? theme.danger : theme.secondary }]} accessibilityLiveRegion="polite">
          {line}
        </Text>
        {isLarge && <View style={styles.under}>{her}</View>}
      </ScrollView>
      <View style={styles.buttons}>{children}</View>
    </View>
  )
}

function Choice({ title, isMain = false, onPress }: { title: string; isMain?: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.button, { backgroundColor: isMain ? theme.ink : theme.selection, opacity: pressed ? 0.7 : 1 }]}>
      <Text style={[styles.words, { color: isMain ? theme.pane : theme.ink }]}>{title}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  page: { flexGrow: 1, paddingTop: 56, paddingHorizontal: 32, gap: 10 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '600', textAlign: 'center' },
  line: { fontSize: 16, lineHeight: 24, textAlign: 'center' },
  under: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 32 },
  buttons: { flexDirection: 'row', gap: 10, paddingHorizontal: 30, minHeight: 50 },
  button: { flex: 1, minHeight: 50, borderRadius: 25, paddingHorizontal: 10, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  words: { fontSize: 17, fontWeight: '600', textAlign: 'center' }
})
