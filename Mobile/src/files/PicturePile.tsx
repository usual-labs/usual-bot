/** Two or more pictures together: a pile you open, not a column of them to scroll past. */
import { Image } from 'expo-image'
import { useContext } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useHold } from '../chat/hold'
import { useTheme } from '../theme'
import { usePicture } from './pictureOf'
import { Files } from './source'

/** Under the first picture: a little turned, and a little out from it. */
const under = [
  { transform: [{ translateX: 2 }, { translateY: 2 }, { rotate: '5deg' }] },
  { transform: [{ translateX: -1 }, { translateY: 3 }, { rotate: '-4deg' }] }
]

export function PicturePile({ paths }: { paths: string[] }) {
  const theme = useTheme()
  const hold = useHold()
  const source = useContext(Files)
  const label = `${paths.length} pictures`
  return (
    <Pressable {...hold} onPress={() => source?.openPicture(paths[0]!, source.profile)} accessibilityRole="imagebutton" accessibilityLabel={label} style={styles.pile}>
      <View style={styles.cards}>
        {paths
          .slice(1, 3)
          .reverse()
          .map((path, index, shown) => (
            <Card key={path} path={path} style={under[shown.length - 1 - index]!} />
          ))}
        <Card path={paths[0]!} />
      </View>
      <Text style={{ color: theme.secondary, fontSize: 13, fontWeight: '500' }}>{label}</Text>
    </Pressable>
  )
}

function Card({ path, style }: { path: string; style?: object }) {
  const theme = useTheme()
  const { picture, failed } = usePicture(path)
  return <Image source={picture} onError={({ error }) => failed(error)} contentFit="cover" style={[styles.card, { backgroundColor: theme.codeFill, borderColor: theme.pane }, style]} accessible={false} />
}

const styles = StyleSheet.create({
  pile: { alignSelf: 'flex-start', gap: 12, padding: 10 },
  cards: { width: 200, height: 200 },
  card: { ...StyleSheet.absoluteFill, borderRadius: 16, borderWidth: 2 }
})
