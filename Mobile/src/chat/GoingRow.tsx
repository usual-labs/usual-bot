import { useContext, useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { sendingFilesWords } from '@/features/rooms/roomFileWords'
import { outboxWords } from '@/features/thread/outboxWords'
import { isVoiceNote } from '@/model/chat/voiceNote'
import { fileKind } from '@/features/files/fileKind'
import { FileTile, FileView } from '../files/FileView'
import { PicturePile } from '../files/PicturePile'
import { Files, type FileSource } from '../files/source'
import { useTheme } from '../theme'
import { Yours } from './Bubbles'
import type { Going } from './going'

/** Yours on its way, from another app or a voice note, as it will look once it's in the chat, drawn from this phone's own files. */
export function GoingRow({ going: { text, files, isSending } }: { going: Going }) {
  const theme = useTheme()
  const chat = useContext(Files)
  const here = useMemo<FileSource | null>(
    // Nothing opens it yet: it isn't among the chat's pictures.
    () => chat && { ...chat, sentImages: new Map(files.map(({ uri, data }) => [uri, data])), openPicture: () => undefined, openPile: () => undefined },
    [chat, files]
  )
  const pictures = files.filter(({ uri }) => fileKind(uri) === 'image')
  const words = !isSending ? outboxWords({ kind: 'waitingForGateway' }) : files.length > 0 ? sendingFilesWords(files.map(({ name }) => name)) : outboxWords({ kind: 'sending' })
  return (
    <View style={styles.row} accessible accessibilityLabel={`${words}. ${text}`}>
      <View style={styles.faded}>
        <Files.Provider value={here}>
          <Yours
            text={text}
            files={
              <>
                {pictures.length > 1 ? <PicturePile paths={pictures.map(({ uri }) => uri)} isYours /> : pictures.map(({ uri }) => <FileView key={uri} path={uri} />)}
                {files.map((file) => !pictures.includes(file) && (['audio', 'video'].includes(fileKind(file.uri)) ? <FileView key={file.uri} path={file.uri} voice={isVoiceNote(file.name)} /> : <FileTile key={file.uri} path={file.uri} name={file.name} />))}
              </>
            }
          />
        </Files.Provider>
      </View>
      <Text style={[styles.words, { color: theme.secondary }]}>{words}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { paddingTop: 10, gap: 4 },
  faded: { opacity: 0.6 },
  words: { alignSelf: 'flex-end', fontSize: 13 }
})
