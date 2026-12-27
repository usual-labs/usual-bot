import { Image } from 'expo-image'
import { createContext, useContext, useEffect, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { describeError } from '@/gateway/errors'
import { pictureSource } from './phone/api'
import { useTheme } from './theme'

/** Whose files a chat's messages name, for loading them from the gateway. */
export const ChatFiles = createContext<{ gatewayId: string; isDemo: boolean; profile: string; sessionId: string | null } | null>(null)

/** A picture a message names, from the gateway. A tap shows it whole; pinch to look closer. */
export function Picture({ path }: { path: string }) {
  const theme = useTheme()
  const window = useWindowDimensions()
  const files = useContext(ChatFiles)
  const [source, setSource] = useState<{ uri: string; headers: Record<string, string> } | null>(null)
  const [shape, setShape] = useState(4 / 3)
  const [problem, setProblem] = useState<string | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const name = path.split('/').at(-1) ?? path

  useEffect(() => {
    if (!files || files.isDemo) return setProblem('The demo’s pictures aren’t in the trial.')
    let left = false
    setProblem(null)
    pictureSource(files.gatewayId, path, files.profile, files.sessionId).then(
      (found) => !left && setSource(found),
      (error: unknown) => !left && setProblem(describeError(error))
    )
    return () => {
      left = true
    }
  }, [files, path])

  if (problem !== null) return <Text style={[styles.problem, { color: theme.secondary, borderColor: theme.border }]}>{`${name}\n${problem}`}</Text>
  return (
    <>
      <Pressable onPress={() => setIsOpen(true)} accessibilityRole="imagebutton" accessibilityLabel={name}>
        <Image
          source={source}
          style={[styles.picture, { aspectRatio: shape, backgroundColor: theme.codeFill }]}
          contentFit="cover"
          onLoad={({ source: { width, height } }) => width > 0 && height > 0 && setShape(Math.min(Math.max(width / height, 0.6), 2.2))}
          onError={({ error }) => setProblem(`Couldn’t load it. ${error}`)}
        />
      </Pressable>
      <Modal visible={isOpen} animationType="fade" onRequestClose={() => setIsOpen(false)}>
        <ScrollView style={styles.viewer} maximumZoomScale={5} minimumZoomScale={1} centerContent>
          <Pressable onPress={() => setIsOpen(false)} accessibilityRole="button" accessibilityLabel="Close">
            <Image source={source} style={{ width: window.width, height: window.height }} contentFit="contain" />
          </Pressable>
        </ScrollView>
        <View style={styles.hint} pointerEvents="none">
          <Text style={{ color: '#ffffff', fontSize: 14 }}>Tap to close</Text>
        </View>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  picture: { width: 260, borderRadius: 14 },
  problem: { fontSize: 14, lineHeight: 19, borderWidth: 1, borderRadius: 12, padding: 12, maxWidth: 260 },
  viewer: { flex: 1, backgroundColor: '#000000' },
  hint: { position: 'absolute', bottom: 48, left: 0, right: 0, alignItems: 'center' }
})
