/**
 * A picture full size: swipe across to its chat's others, pinch or tap twice to zoom, and down to close.
 * Dark in light and dark, as Photos shows pictures. Only the ones beside you are got. A pile's sit a little
 * in from the sides, so the next one's edge shows.
 */
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Image } from 'expo-image'
import { type ComponentRef, memo, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { announce } from '@/components/announce'
import { doubleTapScale, zoomRange } from '@/features/pictures/chatPictures'
import { describeError } from '@/gateway/errors'
import { safeWords, watch } from '@/model/watch/watch'
import { native } from '../../modules/phone-parts'
import { PlainButton } from '../Controls'
import type { Screens } from '../screens'
import { Symbol } from '../Symbol'
import { galleryOf, type ShownPicture } from './gallery'
import type { PictureSource } from './pictureOf'

export function PictureScreen({ route, navigation }: NativeStackScreenProps<Screens, 'Pictures'>) {
  const { pictures, start, isPile } = galleryOf(route.params.id) ?? { pictures: [], start: 0, isPile: false }
  const window = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [index, setIndex] = useState(start)
  const [isZoomed, setZoomed] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const picture = pictures[index]
  const peeks = isPile && pictures.length > 1
  const step = peeks ? window.width - 32 : window.width
  const close = () => navigation.goBack()
  useEffect(() => {
    if (note === null) return
    const ends = setTimeout(() => setNote(null), 2_000)
    return () => clearTimeout(ends)
  }, [note])

  const tell = (words: string) => {
    setNote(words)
    announce(words)
  }
  /** `then` says it's done, or what kept it from being. */
  const use = async (what: string, act: (uri: string) => Promise<unknown>, done?: string) => {
    if (!picture) return
    try {
      await act((await picture.file()).uri)
      watch('picture.used', { what })
      if (done) tell(done)
    } catch (error) {
      watch('problem.picture_used', { what, words: safeWords(error) })
      tell(describeError(error))
    }
  }

  return (
    <View style={styles.screen} onAccessibilityEscape={close}>
      <FlatList
        data={pictures}
        keyExtractor={({ id }) => id}
        renderItem={({ item }) => <Page picture={item} width={step} height={window.height} side={peeks ? 4 : 0} onZoom={setZoomed} onClose={close} />}
        horizontal
        // Zoomed in, a drag moves about the picture.
        scrollEnabled={!isZoomed}
        pagingEnabled={!peeks}
        snapToInterval={peeks ? step : undefined}
        disableIntervalMomentum={peeks}
        decelerationRate="fast"
        contentContainerStyle={peeks && styles.peeks}
        showsHorizontalScrollIndicator={false}
        initialScrollIndex={start}
        getItemLayout={(_, at) => ({ length: step, offset: step * at, index: at })}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        windowSize={3}
        onMomentumScrollEnd={({ nativeEvent }) => {
          const at = Math.min(Math.max(Math.round(nativeEvent.contentOffset.x / step), 0), pictures.length - 1)
          if (at === index) return
          setIndex(at)
          announce(pictures[at]!.spoken)
        }}
      />
      {!isZoomed && picture && (
        <>
          <View style={[styles.top, { paddingTop: insets.top + 4 }]}>
            <Round symbol="xmark" label="Close" onPress={close} />
            <View style={styles.words}>
              <Text style={styles.name} numberOfLines={1}>
                {picture.name}
              </Text>
              {picture.caption !== '' && (
                <Text style={styles.caption} numberOfLines={1}>
                  {picture.caption}
                </Text>
              )}
            </View>
          </View>
          <View style={[styles.bottom, { paddingBottom: insets.bottom + 10 }]}>
            {picture.show && (
              <Round
                symbol="text.bubble"
                label="Show in Chat"
                onPress={() => {
                  close()
                  picture.show!()
                }}
              />
            )}
            {native && <Round symbol="doc.on.doc" label="Copy" onPress={() => void use('copy', (uri) => native!.copyPicture(uri), 'Copied')} />}
            {native && <Round symbol="square.and.arrow.down" label="Save to Photos" onPress={() => void use('save', (uri) => native!.savePicture(uri), 'Saved to Photos')} />}
            <Round symbol="square.and.arrow.up" label="Share" onPress={() => void use('share', (url) => Share.share({ url }))} />
          </View>
        </>
      )}
      {note !== null && (
        <View style={[styles.note, { bottom: insets.bottom + 76 }]}>
          <Text style={styles.name}>{note}</Text>
        </View>
      )}
    </View>
  )
}

/** Pulled down this far at full size, it closes. */
const closePoints = 90

const Page = memo(function Page({ picture, width, height, side, onZoom, onClose }: { picture: ShownPicture; width: number; height: number; side: number; onZoom: (isZoomed: boolean) => void; onClose: () => void }) {
  const [source, setSource] = useState<PictureSource | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [isShown, setShown] = useState(false)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const zoom = useRef(1)
  const tapped = useRef(0)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let left = false
    setProblem(null)
    picture.load().then(
      (found) => !left && setSource(found),
      (error: unknown) => !left && setProblem(describeError(error))
    )
    return () => {
      left = true
    }
  }, [picture, attempt])

  const tap = (x: number, y: number) => {
    const isSecond = Date.now() - tapped.current < 280
    tapped.current = isSecond ? 0 : Date.now()
    if (!isSecond) return
    const [wide, high] = zoom.current > 1.01 ? [width, height] : [width / doubleTapScale, height / doubleTapScale]
    scroll.current?.getScrollResponder()?.scrollResponderZoomTo({ x: x - wide / 2, y: y - high / 2, width: wide, height: high, animated: true })
  }
  const zoomed = (scale: number) => {
    if (scale > 1.01 !== zoom.current > 1.01) onZoom(scale > 1.01)
    zoom.current = scale
  }

  return (
    <ScrollView
      ref={scroll}
      style={{ width, height }}
      contentContainerStyle={{ width, height }}
      minimumZoomScale={zoomRange.min}
      maximumZoomScale={zoomRange.max}
      alwaysBounceVertical
      centerContent
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      contentInsetAdjustmentBehavior="never"
      scrollEventThrottle={32}
      onScroll={({ nativeEvent }) => zoomed(nativeEvent.zoomScale ?? 1)}
      onScrollEndDrag={({ nativeEvent }) => (nativeEvent.zoomScale ?? 1) <= 1.01 && nativeEvent.contentOffset.y < -closePoints && onClose()}
    >
      <Pressable style={[styles.page, { paddingHorizontal: side }]} onPress={({ nativeEvent }) => tap(nativeEvent.locationX, nativeEvent.locationY)} accessibilityRole="image" accessibilityLabel={picture.spoken}>
        {problem === null ? (
          <Image source={source} style={styles.picture} contentFit="contain" onLoad={() => setShown(true)} onError={({ error }) => setProblem(`Couldn’t load it. ${error}`)} />
        ) : (
          <View style={styles.failed}>
            <Text style={styles.problem}>{problem}</Text>
            <PlainButton onPress={() => setAttempt(attempt + 1)} accessibilityRole="button" hitSlop={8} style={styles.again}>
              <Text style={styles.name}>Try Again</Text>
            </PlainButton>
          </View>
        )}
        {problem === null && !isShown && <ActivityIndicator color="#ffffff" style={StyleSheet.absoluteFill} />}
      </Pressable>
    </ScrollView>
  )
})

function Round({ symbol, label, onPress }: { symbol: string; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} style={({ pressed }) => [styles.round, pressed && { opacity: 0.6 }]}>
      <Symbol name={symbol} size={19} color="#ffffff" />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000' },
  page: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
  picture: { width: '100%', height: '100%' },
  peeks: { paddingHorizontal: 16 },
  failed: { alignItems: 'center', gap: 12, paddingHorizontal: 32 },
  problem: { color: '#ffffffcc', fontSize: 16, lineHeight: 22, textAlign: 'center' },
  again: { borderWidth: 1, borderColor: '#ffffff66', borderRadius: 17, paddingHorizontal: 16, paddingVertical: 7 },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 10, backgroundColor: '#00000066' },
  words: { flex: 1 },
  name: { color: '#ffffff', fontSize: 15, fontWeight: '600' },
  caption: { color: '#ffffffb3', fontSize: 13 },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 20, paddingTop: 10, backgroundColor: '#00000066' },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000073', borderWidth: StyleSheet.hairlineWidth, borderColor: '#ffffff40' },
  note: { position: 'absolute', alignSelf: 'center', maxWidth: '86%', borderRadius: 18, paddingHorizontal: 16, paddingVertical: 9, backgroundColor: '#000000b3', borderWidth: StyleSheet.hairlineWidth, borderColor: '#ffffff40' }
})
