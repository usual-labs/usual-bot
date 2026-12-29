/** A file a message names, shown as what it is: a picture, sound or a video to play, or its name to open. */
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useContext } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { shownFileName } from '@/model/chat/pastedText'
import { isSpeechFile } from '@/model/chat/spokenAudio'
import { fileKind } from '@/features/files/fileKind'
import { fileName } from '@/features/thread/mediaSource'
import { useHold } from '../chat/hold'
import type { Screens } from '../screens'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { Picture } from './Picture'
import { Sound, Video } from './Playable'
import { Files } from './source'

/** `voice`: the reply asked for its sound as a voice message. `transcript`: what it says. */
export function FileView({ path, voice = false, transcript, name }: { path: string; voice?: boolean; transcript?: string; /** What to call it, when its path doesn't say. */ name?: string }) {
  const kind = fileKind(path)
  if (kind === 'image') return <Picture path={path} />
  if (kind === 'audio') return <Sound path={path} isVoice={voice || transcript !== undefined || isSpeechFile(path)} transcript={transcript} />
  if (kind === 'video') return <Video path={path} />
  return <FileTile path={path} name={name} />
}

/** A file's name: a tap gets it and shows it, or offers to share what the phone can't show. */
export function FileTile({ path, name = fileName(path) }: { path: string; name?: string }) {
  const navigation = useNavigation<NativeStackNavigationProp<Screens>>()
  const theme = useTheme()
  const hold = useHold()
  const files = useContext(Files)
  // A long paste by what it is, not its made-up name.
  const shown = shownFileName(name)
  const canOpen = files !== null && !files.isDemo
  return (
    <Pressable
      {...hold}
      onPress={canOpen ? () => navigation.navigate('File', { path, gatewayId: files.gatewayId, profile: files.profile, sessionId: files.sessionId }) : undefined}
      accessibilityRole={canOpen ? 'button' : 'text'}
      style={({ pressed }) => [styles.tile, { borderColor: theme.border, backgroundColor: theme.floating, opacity: pressed && canOpen ? 0.7 : 1 }]}
    >
      <Symbol name={shown === name ? 'doc' : 'text.alignleft'} size={20} color={theme.secondary} />
      <View style={styles.words}>
        <Text style={{ color: theme.ink, fontSize: 15, fontWeight: '500' }} numberOfLines={1}>
          {shown}
        </Text>
        <Text style={{ color: theme.secondary, fontSize: 13 }}>{files?.isDemo ? 'Not in the demo' : shown === name ? 'File' : 'Text'}</Text>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  tile: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9, maxWidth: 280 },
  words: { flexShrink: 1 }
})
