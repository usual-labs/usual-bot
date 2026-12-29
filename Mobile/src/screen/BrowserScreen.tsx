import { useHeaderHeight } from '@react-navigation/elements'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Image } from 'expo-image'
import { useEffect, useRef } from 'react'
import { ActivityIndicator, AppState, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'
import type { BotBrowser } from '@/model/screen/botBrowser'
import { stopwatch, watch } from '@/model/watch/watch'
import { Button } from '../Controls'
import type { Screens } from '../screens'
import { useTheme } from '../theme'
import { phoneHub, pictures } from './ways'

/** A Bot's browser, live and to watch only. Pinch to look closer. */
export function BrowserScreen({ route }: NativeStackScreenProps<Screens, 'Browser'>) {
  const app = useApp()
  const gateway = useActiveGateway()
  const contact = gateway?.contact(route.params.id)
  if (!gateway || !contact) return null
  return <Browser browser={phoneHub(app).browser(gateway, contact)} name={contact.name} isOnline={gateway.isDemo || gateway.onlineLink !== null} />
}

function Browser({ browser: given, name, isOnline }: { browser: BotBrowser; name: string; isOnline: boolean }) {
  const theme = useTheme()
  const header = useHeaderHeight()
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const browser = useModel(given)
  const { connection, page, frame } = browser
  const opened = useRef(stopwatch())
  const last = useRef(0)

  useEffect(() => {
    if (isOnline && (browser.connection.kind === 'idle' || browser.connection.kind === 'failed')) {
      opened.current = stopwatch()
      last.current = 0
      browser.connect()
    }
  }, [browser, isOnline])
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => browser.setSeen(state === 'active'))
    return () => {
      listener.remove()
      browser.disconnect()
    }
  }, [browser])
  useEffect(() => {
    watch('browser.state', { now: connection.kind })
    if (connection.kind === 'failed') watch('problem.browser', { words: connection.message })
  }, [connection])

  const shown = () => {
    const now = performance.now()
    if (last.current === 0) watch('browser.live', { ms: opened.current() })
    else pictures.most('gap_ms', Math.round(now - last.current))
    last.current = now
    pictures.add('shown')
  }
  const height = window.height - header - insets.bottom - 60
  return (
    <View style={[styles.screen, { backgroundColor: theme.pane, paddingTop: header }]}>
      <View style={styles.bar}>
        <Text numberOfLines={1} style={{ color: theme.ink, fontSize: 15, fontWeight: '600' }}>
          {page?.title ?? (connection.kind === 'waiting' ? 'Browser closed' : `${name}’s browser`)}
        </Text>
        <Text numberOfLines={1} selectable style={{ color: theme.secondary, fontSize: 13 }}>
          {!isOnline ? 'Offline. The page may be out of date until the gateway is back.' : (page?.url ?? ' ')}
        </Text>
      </View>
      <View style={styles.stage}>
        {frame && (
          <ScrollView maximumZoomScale={6} minimumZoomScale={1} centerContent contentContainerStyle={{ width: window.width, height }}>
            {/* The picture before stays until the next is ready, so it doesn't flash. */}
            <Image source={frame} style={{ width: window.width, height, opacity: connection.kind === 'live' ? 1 : 0.4 }} contentFit="contain" cachePolicy="none" onDisplay={shown} accessibilityLabel={`${name}’s browser`} />
          </ScrollView>
        )}
        {(connection.kind !== 'live' || !frame) && (
          <View style={styles.over} pointerEvents="box-none">
            {browser.isDemo ? (
              <Text style={styles.light}>On your own gateway, the page {name} is on shows here.</Text>
            ) : connection.kind === 'failed' ? (
              <>
                <Text style={styles.light}>{connection.message}</Text>
                <Button title="Try Again" disabled={!isOnline} onPress={() => browser.connect()} />
              </>
            ) : connection.kind === 'waiting' ? (
              <Text style={styles.light}>
                {name}’s browser isn’t open. It opens when {name} browses the web, and shows here as it does.
              </Text>
            ) : (
              <ActivityIndicator color="#ffffff" />
            )}
          </View>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: { height: 60, justifyContent: 'center', gap: 2, paddingHorizontal: 16 },
  stage: { flex: 1, backgroundColor: '#101010' },
  over: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32 },
  light: { color: '#f0f0f0', fontSize: 16, lineHeight: 22, textAlign: 'center' }
})
