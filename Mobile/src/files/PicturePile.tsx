/** Two or more pictures that came together: a fanned pile you open, the first upright in front, with how many there are. */
import { Image } from 'expo-image'
import { useContext, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { fileName } from '@/features/thread/mediaSource'
import { type PileSize, pictureSize, pileLabel, pileRoom, turnedCards } from '@/model/chat/picturePile'
import { watch } from '@/model/watch/watch'
import { useHold } from '../chat/hold'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { usePicture } from './pictureOf'
import { Files, sentPicture } from './source'

/** The size of each first picture seen: one scrolled back to has its place at once. */
const seen = new Map<string, PileSize>()

/** `isYours`: at the right, where what you send is. */
export function PicturePile({ paths, isYours = false }: { paths: readonly string[]; isYours?: boolean }) {
  const hold = useHold()
  const source = useContext(Files)
  const first = paths[0]!
  const own = (source && sentPicture(source, first)?.uri) ?? first
  const [pixels, setPixels] = useState<PileSize | null>(seen.get(first) ?? seen.get(own) ?? null)
  const size = pictureSize(pixels)
  const room = pileRoom(size, paths.length)
  const open = () => {
    watch('picture.pile', { n: paths.length })
    source?.openPile(paths, source.profile)
  }
  return (
    <Pressable {...hold} onPress={open} accessibilityRole="imagebutton" accessibilityLabel={pileLabel(paths.length)} accessibilityHint="Opens the first" style={[styles.pile, isYours && styles.yours, { width: size.width, aspectRatio: size.width / size.height, marginTop: room.above, marginBottom: room.below }]}>
      {turnedCards(paths.length).map(({ picture, x, y, degrees }) => (
        <Card key={paths[picture]} path={paths[picture]!} style={{ transform: [{ translateX: x }, { translateY: y }, { rotate: `${degrees}deg` }] }} />
      ))}
      <Card
        path={first}
        isFront
        onPixels={(found) => {
          seen.set(first, found)
          seen.set(own, found)
          setPixels(found)
        }}
      />
      <View style={styles.count}>
        <Symbol name="square.on.square" size={13} color="#ffffff" />
        <Text style={styles.number}>{paths.length}</Text>
      </View>
    </Pressable>
  )
}

function Card({ path, isFront = false, style, onPixels }: { path: string; isFront?: boolean; style?: object; onPixels?: (size: PileSize) => void }) {
  const theme = useTheme()
  const { picture, problem, failed } = usePicture(path)
  return (
    <View style={[styles.card, { backgroundColor: theme.selection }, isFront && [styles.front, { borderColor: theme.border }], style]}>
      {problem !== null ? (
        <Text numberOfLines={1} style={{ color: theme.secondary, fontSize: 13, paddingHorizontal: 12 }}>
          {fileName(path)}
        </Text>
      ) : (
        <Image source={picture} onLoad={({ source: { width, height } }) => width > 0 && height > 0 && onPixels?.({ width, height })} onError={({ error }) => failed(error)} contentFit={isFront ? 'contain' : 'cover'} style={StyleSheet.absoluteFill} accessible={false} />
      )}
      {picture === null && problem === null && <ActivityIndicator />}
    </View>
  )
}

const styles = StyleSheet.create({
  pile: { alignSelf: 'flex-start', maxWidth: '100%' },
  yours: { alignSelf: 'flex-end' },
  card: { ...StyleSheet.absoluteFill, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  front: { borderWidth: StyleSheet.hairlineWidth },
  count: { position: 'absolute', right: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 8, backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  number: { color: '#ffffff', fontSize: 13, fontWeight: '600' }
})
