/** What goes with the message, over its words, each with a way off. A tap opens it: a picture full size, a paste to change. Videos still being made smaller come last. */
import { File } from 'expo-file-system'
import { Image } from 'expo-image'
import { type ReactNode, useMemo } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { tooLargeNote } from '@/features/composer/attachments'
import { fileKind } from '@/features/files/fileKind'
import { attachmentKind } from '@/model/chat/attachment'
import { isPasted, pasteSummary, shownFileName } from '@/model/chat/pastedText'
import { isVoiceNote } from '@/model/chat/voiceNote'
import { noteClock, transcriptLine, type VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'
import { MarkupView } from '../../modules/phone-parts'
import { PlainButton } from '../Controls'
import { showPictures } from '../files/gallery'
import { clock } from '../files/Playable'
import { Ring } from '../kit/more'
import { asTallAsInside } from '../kit/rows'
import { openMadeFile } from '../navigation'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { type PhoneAttachment, wordsIn } from './attached'
import { type Preparing, videos } from './preparing'

export interface AttachedActions {
  remove: (file: PhoneAttachment) => void
  openPaste: (file: PhoneAttachment) => void
  markUp: (file: PhoneAttachment) => void
}

export function AttachedFiles({ files, preparing, isSending, notes, actions }: { files: readonly PhoneAttachment[]; preparing: readonly Preparing[]; isSending: boolean; notes: VoiceNoteRecorder; actions: AttachedActions }) {
  return (
    <ScrollView horizontal style={asTallAsInside} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
      {files.map((file) => (
        <Tile key={file.id} file={file} isSending={isSending} notes={notes} actions={actions} />
      ))}
      {preparing.map((video) => (
        <View key={video.id}>
          <VideoPicture picture={video.picture} spoken={[video.name, video.seconds === null ? null : clock(video.seconds), video.phase === 'preparing' ? `preparing, ${Math.round(video.share * 100)} percent` : video.phase].filter(Boolean).join(', ')} pill={video.phase === 'waiting' ? 'Waiting' : video.phase === 'preparing' && video.seconds !== null ? clock(video.seconds) : null}>
            {video.phase === 'loading' ? <ActivityIndicator color="#ffffff" /> : video.phase === 'preparing' && <Ring share={Math.max(video.share, 0.02)} size={28} color="#ffffff" under="#ffffff73" />}
          </VideoPicture>
          <Corner symbol="xmark" label={`Remove ${video.name}`} onPress={() => videos.remove(video.id)} />
        </View>
      ))}
    </ScrollView>
  )
}

/** A video's first moments, dimmed with how far along it is until it's ready to go. */
function VideoPicture({ picture, spoken, pill, isReady = false, children }: { picture: string | null; spoken: string; pill: string | null; isReady?: boolean; children?: ReactNode }) {
  const theme = useTheme()
  return (
    <View accessible={!isReady} accessibilityLabel={spoken} style={[styles.video, { backgroundColor: theme.chip }]}>
      {picture !== null && <Image source={picture} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} />}
      {!isReady && <View style={[StyleSheet.absoluteFill, styles.dimmed]}>{children}</View>}
      {pill !== null && (
        <Text style={styles.pill} maxFontSizeMultiplier={1.3}>
          {pill}
        </Text>
      )}
    </View>
  )
}

/** A small round button in a tile's corner. */
function Corner({ symbol, label, hint, low = false, disabled, onPress }: { symbol: string; label: string; hint?: string; low?: boolean; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <PlainButton onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} hitSlop={6} style={[styles.corner, low ? { bottom: 0 } : { top: 0 }]}>
      <View style={[styles.dot, { backgroundColor: theme.ink }]}>
        <Symbol name={symbol} size={9} color={theme.pane} />
      </View>
    </PlainButton>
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
  const video = videos.ready.get(file.id)
  if ((isPicture || video) && !problem) {
    return (
      <View style={isSending && styles.going}>
        <Pressable onPress={open} disabled={isSending} accessibilityRole="button" accessibilityLabel={isPicture ? `Picture ${title}. ${about}` : `${title}. ${video!.seconds === null ? '' : `${clock(video!.seconds)}, `}${about}`} accessibilityHint="Opens it">
          {video ? <VideoPicture picture={video.picture} spoken="" pill={video.seconds === null ? null : clock(video.seconds)} isReady /> : <Image source={file.uri} style={[styles.picture, { backgroundColor: theme.chip }]} contentFit="cover" accessible={false} />}
        </Pressable>
        <Corner symbol="xmark" label={`Remove ${title}`} disabled={isSending} onPress={() => actions.remove(file)} />
        {MarkupView && attachmentKind(file) === 'image' && <Corner symbol="pencil.tip" label={`Mark up ${file.name}`} hint="Draw on it and add numbered notes" low disabled={isSending} onPress={() => actions.markUp(file)} />}
      </View>
    )
  }
  return (
    <View style={[styles.file, { backgroundColor: theme.chip, opacity: isSending ? 0.5 : 1 }]}>
      <PlainButton onPress={open} disabled={isSending} accessibilityRole="button" accessibilityLabel={`${title}. ${about}`} accessibilityHint="Opens it" style={styles.open}>
        {isPicture ? <Image source={file.uri} style={styles.small} contentFit="cover" accessible={false} /> : <Symbol name={isPaste ? 'doc.plaintext' : isNote ? 'waveform' : kind === 'video' ? 'film' : 'doc'} size={22} color={theme.secondary} />}
        <View style={styles.words}>
          <Text numberOfLines={1} style={{ color: theme.ink, fontSize: 14 }}>
            {title}
          </Text>
          <Text numberOfLines={2} style={{ color: problem ? theme.danger : theme.secondary, fontSize: 12, lineHeight: 16 }}>
            {about}
          </Text>
        </View>
      </PlainButton>
      <PlainButton onPress={() => actions.remove(file)} disabled={isSending} accessibilityRole="button" accessibilityLabel={`Remove ${title}`} hitSlop={8}>
        <Symbol name="xmark.circle.fill" size={20} color={theme.secondary} />
      </PlainButton>
    </View>
  )
}

const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

const styles = StyleSheet.create({
  row: { gap: 8, paddingHorizontal: 12, paddingTop: 12 },
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, borderCurve: 'continuous', padding: 8, maxWidth: 280 },
  open: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  small: { width: 40, height: 40, borderRadius: 8 },
  picture: { width: 64, height: 64, borderRadius: 12 },
  going: { opacity: 0.5 },
  video: { width: 104, height: 64, borderRadius: 12, borderCurve: 'continuous', overflow: 'hidden' },
  dimmed: { backgroundColor: '#00000073', alignItems: 'center', justifyContent: 'center', paddingBottom: 18 },
  pill: { position: 'absolute', left: 4, bottom: 4, overflow: 'hidden', borderRadius: 10, paddingHorizontal: 7, paddingVertical: 3, backgroundColor: '#00000099', color: '#ffffff', fontSize: 11.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  corner: { position: 'absolute', right: 0, padding: 4 },
  dot: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  words: { flexShrink: 1 }
})
