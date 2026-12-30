/**
 * The app's face at work on an update, in her circle: the Mac's drawing (Web/artwork/updating), in a web page,
 * as React Native draws no SVG without a package that needs a new install. A picture of how she starts
 * is there until the page has drawn. Decoration: the words beside her say it all.
 */
import { Image } from 'expo-image'
import { useEffect, useRef, useState } from 'react'
import { StyleSheet, useColorScheme, View } from 'react-native'
import type { Scene } from '@/model/checkup/updateWait'
import { page } from './pages/made/her'
import { type Page, PageView } from './PageView'
import { useTheme } from './theme'

/** How she looks as she waits, and when she has caught the parcel (`updateTimes.caughtMs`). */
export const herPictures = {
  waiting: { light: require('@artwork/updating/her-waiting-light.png') as number, dark: require('@artwork/updating/her-waiting-dark.png') as number },
  parcel: { light: require('@artwork/updating/her-parcel-light.png') as number, dark: require('@artwork/updating/her-parcel-dark.png') as number }
}

/** Her circle on the update screen, in points. */
export const herSize = 176

const starts = { waiting: { scene: 'waiting', at: 0 }, parcel: { scene: 'parcel', at: 2.9 } } as const

/** `from`: what she was doing before she was drawn here. */
export function Her({ scene, from, size }: { scene: Scene; from: keyof typeof starts; size: number }) {
  const look = useColorScheme() === 'dark' ? 'dark' : 'light'
  const view = useRef<Page>(null)
  const start = useRef(from).current
  const [isLoaded, setLoaded] = useState(false)
  const [isDrawn, setDrawn] = useState(false)
  useEffect(() => {
    if (isLoaded) view.current?.injectJavaScript(`show(${JSON.stringify(scene)}, ${JSON.stringify(starts[start])}); true`)
  }, [isLoaded, scene, start])
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: look === 'dark' ? '#ffffff' : '#f0f0f0' }} pointerEvents="none" accessibilityElementsHidden>
      <PageView
        ref={view}
        source={{ html: page }}
        originWhitelist={['*']}
        style={styles.page}
        scrollEnabled={false}
        onLoadEnd={() => setLoaded(true)}
        onMessage={() => setDrawn(true)}
        onContentProcessDidTerminate={() => {
          // iOS took its memory while the app was away.
          setDrawn(false)
          setLoaded(false)
          view.current?.reload()
        }}
      />
      {!isDrawn && <Image source={herPictures[start][look]} style={StyleSheet.absoluteFill} />}
    </View>
  )
}

/** Where the update screen has her, over the app that starts again until that screen is up. */
export function HerMeanwhile() {
  const theme = useTheme()
  const look = useColorScheme() === 'dark' ? 'dark' : 'light'
  return (
    <View style={[styles.meanwhile, { backgroundColor: theme.pane }]} testID="her-meanwhile" accessibilityElementsHidden>
      <Image source={herPictures.parcel[look]} style={{ width: herSize, height: herSize }} />
    </View>
  )
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: 'transparent' }, meanwhile: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' } })
