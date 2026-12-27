import { Image } from 'expo-image'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { tooLargeNote } from '@/features/composer/attachments'
import { fileKind } from '@/features/files/fileKind'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import type { PhoneAttachment } from './attached'

/** What goes with the message, over its words, each with a way off. */
export function AttachedFiles({ files, isSending, onRemove }: { files: readonly PhoneAttachment[]; isSending: boolean; onRemove: (id: string) => void }) {
  const theme = useTheme()
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
      {files.map((file) => {
        const problem = tooLargeNote(file)
        return (
          <View key={file.id} style={[styles.file, { backgroundColor: theme.chip, opacity: isSending ? 0.5 : 1 }]}>
            {fileKind(file.name) === 'image' ? <Image source={file.uri} style={styles.picture} contentFit="cover" accessible={false} /> : <Symbol name={fileKind(file.name) === 'video' ? 'film' : 'doc'} size={22} color={theme.secondary} />}
            <View style={styles.words}>
              <Text numberOfLines={1} style={{ color: theme.ink, fontSize: 14 }}>
                {file.name}
              </Text>
              <Text numberOfLines={2} style={{ color: problem ? theme.danger : theme.secondary, fontSize: 12 }}>
                {problem ?? `${size(file.data.size)}${isSending ? ' · Sending' : ''}`}
              </Text>
            </View>
            <Pressable onPress={() => onRemove(file.id)} disabled={isSending} accessibilityRole="button" accessibilityLabel={`Remove ${file.name}`} hitSlop={10}>
              <Symbol name="xmark.circle.fill" size={20} color={theme.secondary} />
            </Pressable>
          </View>
        )
      })}
    </ScrollView>
  )
}

const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

const styles = StyleSheet.create({
  row: { gap: 8, paddingHorizontal: 12, paddingTop: 12 },
  file: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 14, padding: 8, maxWidth: 240 },
  picture: { width: 40, height: 40, borderRadius: 8 },
  words: { flexShrink: 1 }
})
