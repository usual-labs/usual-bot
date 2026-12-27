/** What goes with the message, over its words, each with a way off. A tap opens it: a picture full size, a paste to change. */
import { File } from 'expo-file-system'
import { Image } from 'expo-image'
import { useMemo } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { tooLargeNote } from '@/features/composer/attachments'
import { fileKind } from '@/features/files/fileKind'
import { attachmentKind } from '@/model/chat/attachment'
import { isPasted, pasteSummary, shownFileName } from '@/model/chat/pastedText'
import { isVoiceNote } from '@/model/chat/voiceNote'
import { noteClock, transcriptLine, type VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'
import { MarkupView } from '../../modules/phone-parts'
import { showPictures } from '../files/gallery'
import { openMadeFile } from '../navigation'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { type PhoneAttachment, wordsIn } from './attached'

export interface AttachedActions {
  remove: (file: PhoneAttachment) => void
  openPaste: (file: PhoneAttachment) => void
  markUp: (file: PhoneAttachment) => void
}

export function AttachedFiles({ files, isSending, notes, actions }: { files: readonly PhoneAttachment[]; isSending: boolean; notes: VoiceNoteRecorder; actions: AttachedActions }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
      {files.map((file) => (
        <Tile key={file.id} file={file} isSending={isSending} notes={notes} actions={actions} />
      ))}
    </ScrollView>
  )
}

function Tile({ file, isSending, notes, actions }: { file: PhoneAttachment; isSending: boolean; notes: VoiceNoteRecorder; actions: AttachedActions }) {
  const theme = useTheme()
  const problem = tooLargeNote(file)
  const isPaste = isPasted(file.name)
  const isNote = isVoiceNote(file.name)
  const kind = fileKind(file.name)
  const isPicture = kind === 'image'
  const paste = useMemo(() => (isPaste ? pasteSummary(wordsIn(file), file.data.size) : null), [file, isPaste])
  const seconds = notes.durations.get(file.id)
  const title = isNote ? `Voice note${seconds === undefined ? '' : `, ${noteClock(seconds)}`}` : shownFileName(file.name)
  const about = problem ?? (isSending ? 'Sending' : paste ? `${paste.firstLine}\n${paste.size}` : isNote ? (transcriptLine(notes.transcripts.get(file.id)) ?? size(file.data.size)) : `${size(file.data.size)}${file.notes?.length ? `, ${file.notes.length === 1 ? '1 note' : `${file.notes.length} notes`}` : ''}`)
  const open = () => {
    if (isPaste) actions.openPaste(file)
    else if (isPicture) showPictures([{ id: file.id, name: file.name, load: async () => ({ uri: file.uri, headers: {} }), file: async () => new File(file.uri), caption: file.name, spoken: `Picture ${file.name}`, show: null }], 0)
    else openMadeFile(file.uri, file.name)
  }
  return (
    <View style={[styles.file, { backgroundColor: theme.chip, opacity: isSending ? 0.5 : 1 }]}>
      <Pressable onPress={open} disabled={isSending} accessibilityRole="button" accessibilityLabel={`${title}. ${about}`} accessibilityHint="Opens it" style={styles.open}>
        {isPicture ? <Image source={file.uri} style={styles.picture} contentFit="cover" accessible={false} /> : <Symbol name={isPaste ? 'doc.plaintext' : isNote ? 'waveform' : kind === 'video' ? 'film' : 'doc'} size={22} color={theme.secondary} />}
        <View style={styles.words}>
          <Text numberOfLines={1} style={{ color: theme.ink, fontSize: 14 }}>
            {title}
          </Text>
          <Text numberOfLines={2} style={{ color: problem ? theme.danger : theme.secondary, fontSize: 12, lineHeight: 16 }}>
            {about}
          </Text>
        </View>
      </Pressable>
      {MarkupView && isPicture && attachmentKind(file) === 'image' && (
        <Pressable onPress={() => actions.markUp(file)} disabled={isSending} accessibilityRole="button" accessibilityLabel={`Mark up ${file.name}`} hitSlop={8}>
          <Symbol name="pencil.tip.crop.circle" size={21} color={theme.secondary} />
        </Pressable>
      )}
      <Pressable onPress={() => actions.remove(file)} disabled={isSending} accessibilityRole="button" accessibilityLabel={`Remove ${title}`} hitSlop={8}>
        <Symbol name="xmark.circle.fill" size={20} color={theme.secondary} />
      </Pressable>
    </View>
  )
}

const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

const styles = StyleSheet.create({
  row: { gap: 8, paddingHorizontal: 12, paddingTop: 12 },
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, borderCurve: 'continuous', padding: 8, maxWidth: 280 },
  open: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  picture: { width: 40, height: 40, borderRadius: 8 },
  words: { flexShrink: 1 }
})
