import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Directory, File, Paths } from 'expo-file-system'
import { useVideoPlayer, VideoView } from 'expo-video'
import { useEffect, useLayoutEffect, useState } from 'react'
import { ActivityIndicator, Pressable, Share, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { extensionOf, fileKind } from '@/features/files/fileKind'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { useHeaderHeight } from '@react-navigation/elements'
import { PageView } from './PageView'
import { pictureSource } from './phone/api'
import type { Screens } from './screens'
import { Symbol } from './Symbol'
import { useTheme } from './theme'

/** A file a message names: got from the gateway, then shown, or shared if the phone can't show it. */
export function FileScreen({ route, navigation }: NativeStackScreenProps<Screens, 'File'>) {
  const { path, gatewayId, profile, sessionId } = route.params
  const name = path.split('/').at(-1) ?? path
  const theme = useTheme()
  const header = useHeaderHeight()
  const insets = useSafeAreaInsets()
  const [uri, setURI] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    let left = false
    const ms = stopwatch()
    const kind = extensionOf(name)
    getFile(gatewayId, path, name, profile, sessionId).then(
      (file) => {
        watch('file.got', { kind, kb: Math.round(file.size / 1024), ms: ms() })
        if (!left) setURI(file.uri)
      },
      (error: unknown) => {
        watch('problem.file', { kind, words: safeWords(error), ms: ms() })
        if (!left) setProblem('The file couldn’t be loaded. It may be gone from the gateway, or the gateway may be out of reach.')
      }
    )
    return () => {
      left = true
    }
  }, [gatewayId, path, name, profile, sessionId])

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () =>
        uri === null ? null : (
          <Pressable onPress={() => void Share.share({ url: uri })} accessibilityRole="button" accessibilityLabel="Share" hitSlop={8} style={styles.share}>
            <Symbol name="square.and.arrow.up" size={22} color={theme.ink} />
          </Pressable>
        )
    })
  }, [navigation, uri, theme])

  const kind = fileKind(name)
  return (
    <View style={[styles.screen, { backgroundColor: theme.pane, paddingTop: header, paddingBottom: kind === 'video' || kind === 'audio' ? insets.bottom : 0 }]}>
      {problem !== null ? <Text style={[styles.words, { color: theme.secondary }]}>{problem}</Text> : uri === null ? <ActivityIndicator style={styles.screen} /> : kind === 'video' || kind === 'audio' ? <Player uri={uri} /> : <PageView source={{ uri }} originWhitelist={['file://*']} allowingReadAccessToURL={uri} style={{ backgroundColor: theme.pane }} onError={() => watch('problem.file_page', { kind: extensionOf(name) })} />}
    </View>
  )
}

async function getFile(gatewayId: string, path: string, name: string, profile: string, sessionId: string | null): Promise<File> {
  const { uri, headers } = await pictureSource(gatewayId, path, profile, sessionId)
  const folder = new Directory(Paths.cache, 'opened')
  if (!folder.exists) folder.create()
  return File.downloadFileAsync(uri, new File(folder, name), { headers, idempotent: true })
}

function Player({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (made) => made.play())
  return <VideoView player={player} style={styles.screen} allowsPictureInPicture fullscreenOptions={{ enable: true }} />
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  words: { fontSize: 16, lineHeight: 22, textAlign: 'center', padding: 32 },
  share: { minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' }
})
