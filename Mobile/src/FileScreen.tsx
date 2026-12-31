import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { Directory, File, Paths } from 'expo-file-system'
import { useVideoPlayer, VideoView } from 'expo-video'
import { useEffect, useLayoutEffect, useState } from 'react'
import { ActivityIndicator, Share, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { extensionOf, fileKind } from '@/features/files/fileKind'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { useHeaderHeight } from '@react-navigation/elements'
import { PlainButton } from './Controls'
import { PageView } from './PageView'
import { download } from './phone/api'
import type { GatewayFile, Screens } from './screens'
import { Symbol } from './Symbol'
import { useTheme } from './theme'

/** A file a message names: got from the gateway, then shown, or shared if the phone can't show it. */
export function FileScreen({ route, navigation }: NativeStackScreenProps<Screens, 'File'>) {
  const { params } = route
  const here = 'uri' in params ? params.uri : null
  const name = fileTitle(params)
  const theme = useTheme()
  const header = useHeaderHeight()
  const insets = useSafeAreaInsets()
  const [uri, setURI] = useState<string | null>(here)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    if ('uri' in params) return
    let left = false
    const ms = stopwatch()
    const kind = extensionOf(name)
    getFile(params, name).then(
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
  }, [params, name])

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () =>
        uri === null ? null : (
          <PlainButton onPress={() => void Share.share({ url: uri })} accessibilityRole="button" accessibilityLabel="Share" hitSlop={8} style={styles.share}>
            <Symbol name="square.and.arrow.up" size={22} color={theme.ink} />
          </PlainButton>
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

export const fileTitle = (params: Screens['File']) => ('uri' in params ? params.name : (params.path.split('/').at(-1) ?? params.path))

/** Always from the gateway: a Bot writes over its own files. */
async function getFile({ gatewayId, path, profile, sessionId }: GatewayFile, name: string): Promise<File> {
  const folder = new Directory(Paths.cache, 'opened')
  if (!folder.exists) folder.create()
  return download(gatewayId, path, profile, sessionId, new File(folder, name))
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
