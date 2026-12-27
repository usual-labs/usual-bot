/** The emoji on a message: yours, which a tap takes off, and the Bot's. */
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { useTheme } from '../theme'
import { usePlace } from './place'

export function Reactions({ item, isMine }: { item: TranscriptItem; isMine: boolean }) {
  const theme = useTheme()
  const { actions } = usePlace()
  if (item.reactions.length === 0) return null
  return (
    <View style={[styles.row, isMine && styles.end]}>
      {item.reactions.map(({ emoji, byAgent }) => (
        <Pressable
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
        </Pressable>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 4, marginTop: -6, paddingHorizontal: 10 },
  end: { justifyContent: 'flex-end' },
  chip: { minWidth: 30, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  emoji: { fontSize: 14 }
})
