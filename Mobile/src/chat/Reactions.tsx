/** Under a message: Stop Reading while it's read aloud, and the emoji on it: yours, which a tap takes off, and the Bot's. */
import { useSyncExternalStore } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { readAloudModel } from '@/model/voice/readAloud'
import { PlainButton } from '../Controls'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { usePlace } from './place'

export function Reactions({ item, isMine }: { item: TranscriptItem; isMine: boolean }) {
  const theme = useTheme()
  const { actions } = usePlace()
  if (item.reactions.length === 0) return null
  return (
    <View style={[styles.row, isMine && styles.end]}>
      {item.reactions.map(({ emoji, byAgent }) => (
        <PlainButton
          key={`${emoji}${byAgent}`}
          disabled={byAgent}
          onPress={() => actions.react(emoji, item)}
          accessibilityRole={byAgent ? 'text' : 'button'}
          accessibilityLabel={byAgent ? `${actions.agentName} reacted ${emoji}` : `You reacted ${emoji}`}
          accessibilityHint={byAgent ? undefined : 'Takes it off'}
          hitSlop={6}
          style={[styles.chip, { backgroundColor: theme.bubble, borderColor: theme.pane }]}
        >
          <Text style={styles.emoji}>{emoji}</Text>
        </PlainButton>
      ))}
    </View>
  )
}

/** Read by a small piece of its own: a reading starting elsewhere doesn't draw every message again. */
export function StopReading({ readingKey }: { readingKey: string }) {
  const theme = useTheme()
  const isReading = useSyncExternalStore(readAloudModel.subscribe, () => readAloudModel.key === readingKey)
  if (!isReading) return null
  return (
    <PlainButton onPress={() => readAloudModel.stop()} accessibilityRole="button" hitSlop={8} style={[styles.stop, { backgroundColor: theme.selection }]}>
      <Symbol name="stop.fill" size={11} color={theme.ink} />
      <Text style={{ color: theme.ink, fontSize: 14, fontWeight: '500' }}>Stop Reading</Text>
    </PlainButton>
  )
}

const styles = StyleSheet.create({
  stop: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, borderRadius: 15, paddingHorizontal: 12, paddingVertical: 6 },
  row: { flexDirection: 'row', gap: 4, marginTop: -6, paddingHorizontal: 10 },
  end: { justifyContent: 'flex-end' },
  chip: { minWidth: 30, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  emoji: { fontSize: 14 }
})
