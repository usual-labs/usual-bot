/** The files that came with a room message: pictures small, anything else by name. A tap opens one. */
import { Image } from 'expo-image'
import { useContext, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { fileSizeWords } from '@/lib/fileSize'
import { describeError } from '@/gateway/errors'
import { isVoiceNote } from '@/model/chat/voiceNote'
import { opensFiles } from '@/model/rooms/roomFiles'
import type { RoomFile } from '@/model/rooms/roomMessages'
import { useModel } from '@/model/observable'
import type { RoomThread } from '@/model/rooms/RoomThread'
import { useHold } from '../chat/hold'
import { usePlace } from '../chat/place'
import { FileView } from '../files/FileView'
import { showPictures } from '../files/gallery'
import { Files, type FileSource } from '../files/source'
import { sayProblem } from '../kit/dialogs'
import { openMadeFile } from '../navigation'
import { copies } from '../phone/copies'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { getRoomFile } from './roomFile'

export function RoomFiles({ files, transcript = null }: { files: readonly RoomFile[]; /** What a voice note among them says. */ transcript?: string | null }) {
  const { room } = usePlace()
  if (!room) return null
  return (
    <View style={styles.files}>
      {files.map((file) => (isVoiceNote(file.name) && opensFiles(room) ? <VoiceNote key={file.attachmentId} file={file} room={room} transcript={transcript} /> : <Tile key={file.attachmentId} file={file} room={room} />))}
    </View>
  )
}

function VoiceNote({ file, room, transcript }: { file: RoomFile; room: RoomThread; transcript: string | null }) {
  const chat = useContext(Files)
  const here = useMemo<FileSource | null>(() => chat && { ...chat, own: () => getRoomFile(room, file) }, [chat, room, file])
  return (
    <Files.Provider value={here}>
      <FileView path={file.name} voice transcript={transcript ?? undefined} />
    </Files.Provider>
  )
}

function Tile({ file, room }: { file: RoomFile; room: RoomThread }) {
  const theme = useTheme()
  const hold = useHold()
  const opens = opensFiles(room)
  const isPicture = file.kind === 'image'
  const [small, setSmall] = useState<string | null>(null)
  const [isLoading, setLoading] = useState(false)
  const { clearing } = useModel(copies)
  useEffect(() => {
    if (!isPicture || !opens) return
    let left = false
    getRoomFile(room, file).then(
      ({ uri }) => !left && setSmall(uri),
      // One that didn't come is its name, and a tap says why.
      () => undefined
    )
    return () => {
      left = true
    }
  }, [room, file, isPicture, opens, clearing])

  const open = async () => {
    setLoading(true)
    try {
      const got = await getRoomFile(room, file)
      if (isPicture) showPictures([{ id: file.attachmentId, name: file.name, load: async () => ({ uri: got.uri, headers: {} }), file: async () => got, caption: '', spoken: `Picture ${file.name}`, show: null }], 0)
      else openMadeFile(got.uri, file.name)
    } catch (error) {
      sayProblem('The file didn’t open', `“${file.name}” couldn’t be read from the gateway. ${describeError(error)}`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <Pressable {...hold} onPress={() => void open()} disabled={!opens || isLoading} accessibilityRole={isPicture ? 'imagebutton' : 'button'} accessibilityLabel={`${isPicture ? 'Image' : 'File'} ${file.name}`} accessibilityHint={opens ? undefined : 'This gateway can’t send files back'}>
      {small !== null ? (
        <Image source={{ uri: small }} style={styles.picture} contentFit="cover" />
      ) : (
        <View style={[styles.tile, { backgroundColor: theme.selection }]}>
          {isLoading ? <ActivityIndicator size="small" /> : <Symbol name={isPicture ? 'photo' : 'doc.text'} size={18} color={theme.secondary} />}
          <View style={styles.words}>
            <Text style={{ color: theme.ink, fontSize: 15 }} numberOfLines={1}>
              {file.name}
            </Text>
            <Text style={{ color: theme.secondary, fontSize: 13 }}>{fileSizeWords(file.size)}</Text>
          </View>
        </View>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  files: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  picture: { width: 96, height: 96, borderRadius: 14 },
  tile: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 7 },
  words: { flexShrink: 1, maxWidth: 220 }
})
