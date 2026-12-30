import { Image } from 'expo-image'
import { useContext, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { fileName } from '@/features/thread/mediaSource'
import { PlainButton } from '../Controls'
import { useHold } from '../chat/hold'
import { useTheme } from '../theme'
import { usePicture } from './pictureOf'
import { Files, sentPicture } from './source'

/** The shape of each picture seen: one scrolled back to has its place at once. */
const shapes = new Map<string, number>()

/** A picture in a message. A tap shows it whole, among the chat's others. */
export function Picture({ path, width = 260 }: { path: string; width?: number }) {
  const theme = useTheme()
  const source = useContext(Files)
  const hold = useHold()
  const { picture, problem, failed, retry } = usePicture(path)
  // What you sent changes its name once the gateway has it; the picture is the same.
  const own = (source && sentPicture(source, path)?.uri) ?? path
  const [shape, setShape] = useState(shapes.get(path) ?? shapes.get(own) ?? 4 / 3)
  const name = fileName(path)
  if (problem !== null) return <FileProblem name={name} message={problem} retry={source?.isDemo ? null : retry} />
  return (
    <Pressable {...hold} onPress={() => source?.openPicture(path, source.profile)} accessibilityRole="imagebutton" accessibilityLabel={`Picture ${name}`}>
      <Image
        source={picture}
        style={[styles.picture, { width, aspectRatio: shape, backgroundColor: theme.codeFill }]}
        contentFit="cover"
        onLoad={({ source: { width: wide, height: high } }) => {
          if (wide <= 0 || high <= 0) return
          const found = Math.min(Math.max(wide / high, 0.6), 2.2)
          shapes.set(path, found)
          shapes.set(own, found)
          setShape(found)
        }}
        onError={({ error }) => failed(error)}
      />
      {picture === null && <ActivityIndicator style={StyleSheet.absoluteFill} />}
    </Pressable>
  )
}

/** A file that didn't come: why, and another try. */
export function FileProblem({ name, message, retry }: { name: string; message: string; retry: (() => void) | null }) {
  const theme = useTheme()
  return (
    <View style={[styles.problem, { borderColor: theme.border, backgroundColor: theme.codeFill }]}>
      <Text style={{ color: theme.ink, fontSize: 14, fontWeight: '600' }} numberOfLines={1}>
        {name}
      </Text>
      <Text style={{ color: theme.secondary, fontSize: 14, lineHeight: 19 }}>{message}</Text>
      {retry && (
        <PlainButton onPress={retry} accessibilityRole="button" hitSlop={10}>
          <Text style={{ color: theme.ink, fontSize: 14, fontWeight: '600' }}>Try Again</Text>
        </PlainButton>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  picture: { borderRadius: 14, maxWidth: '100%' },
  problem: { gap: 4, borderWidth: 1, borderRadius: 14, padding: 12, maxWidth: 300 }
})
