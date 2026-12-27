/** The character a new Bot starts with: shown at once, and drawn as the picture it's sent with, so it wears it in every app. */
import { Image } from 'expo-image'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { useEffect, useState } from 'react'
import { Image as Asset, StyleSheet, View } from 'react-native'
import { starterFill } from '@/model/bots/botStarters'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { characterPicture } from '../avatars'
import { PageView } from '../PageView'

const edge = 512

export function StarterFace({ character, size }: { character: string; size: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: starterFill(character) }} accessible={false}>
      <Image source={characterPicture(character)} style={styles.art} contentFit="contain" />
    </View>
  )
}

/** As `starterPicture` draws it, on a page's canvas: nothing else in the app puts a picture on a colour. */
const canvas = (character: string, art: string) => `<canvas id="c" width="${edge}" height="${edge}"></canvas><script>
const art = new Image()
art.onload = () => {
  const page = document.getElementById('c'), draw = page.getContext('2d'), side = ${edge} * 1.15, inset = (${edge} - side) / 2
  draw.fillStyle = '${starterFill(character)}'
  draw.fillRect(0, 0, ${edge}, ${edge})
  draw.imageSmoothingQuality = 'high'
  draw.drawImage(art, inset, inset, side, side)
  ReactNativeWebView.postMessage(page.toDataURL('image/png'))
}
art.src = 'data:image/png;base64,${art}'
</script>`

/** Draws nothing you see. Without a picture the Bot gets the face of its ID, as any other. */
export function DrawStarter({ character, drawn }: { character: string; drawn: (picture: string) => void }) {
  const [page, setPage] = useState<string | null>(null)
  const [ms] = useState(stopwatch)
  useEffect(() => {
    let isLeft = false
    const load = async () => {
      const whole = await ImageManipulator.manipulate(Asset.resolveAssetSource(characterPicture(character))!.uri).resize({ width: edge, height: edge }).renderAsync()
      const { base64 } = await whole.saveAsync({ format: SaveFormat.PNG, base64: true })
      if (base64 && !isLeft) setPage(canvas(character, base64))
    }
    load().catch((error: unknown) => watch('problem.starter_picture', { words: safeWords(error) }))
    return () => {
      isLeft = true
    }
  }, [character])
  if (!page) return null
  return (
    <View style={styles.unseen} pointerEvents="none" accessibilityElementsHidden>
      <PageView
        source={{ html: page }}
        onMessage={({ nativeEvent }) => {
          if (!nativeEvent.data.startsWith('data:image/png')) return
          watch('starter.drawn', { ms: ms(), kb: Math.round(nativeEvent.data.length / 1366) })
          drawn(nativeEvent.data)
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  // The art keeps a clear margin: this fills more of the circle.
  art: { width: '100%', height: '100%', transform: [{ scale: 1.15 }] },
  unseen: { position: 'absolute', width: 1, height: 1, opacity: 0 }
})
