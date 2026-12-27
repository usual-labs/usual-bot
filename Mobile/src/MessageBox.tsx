import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect'
import * as Haptics from 'expo-haptics'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { DraftEntry } from '@/model/drafts'
import { useModel } from '@/model/observable'
import { useTheme } from './theme'

/** The message box: it grows with what you write, and its button sends, or stops a reply. */
export function MessageBox({ name, thread, draft, onSent }: { name: string; thread: ChatThread; draft: DraftEntry; onSent: () => void }) {
  const theme = useTheme()
  const text = useModel(draft).text
  const setText = (words: string) => draft.setText(words)
  // Offline, what you send waits here and goes once the chat is back.
  const canSend = text.trim() !== '' && (thread.canSend || thread.canHold)
  const stops = thread.state.isRunning && !canSend

  const press = () => {
    if (stops) return thread.stop()
    if (!canSend) return
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    thread.send(text)
    setText('')
    onSent()
  }

  return (
    <View style={styles.outer}>
      <GlassView style={[styles.box, !isLiquidGlassAvailable() && { backgroundColor: theme.floating, borderColor: theme.border, borderWidth: 1 }]} isInteractive>
        <TextInput
          style={[styles.input, { color: theme.ink }]}
          value={text}
          onChangeText={setText}
          placeholder={thread.questionTheBoxAnswers ? `Answer ${name}` : `Message ${name}`}
          placeholderTextColor={theme.secondary}
          multiline
        />
        <Pressable
          onPress={press}
          disabled={!canSend && !stops}
          accessibilityRole="button"
          accessibilityLabel={stops ? 'Stop' : 'Send'}
          hitSlop={6}
          style={[styles.button, { backgroundColor: theme.ink, opacity: canSend || stops ? 1 : 0.25 }]}
        >
          <Text style={[styles.symbol, { color: theme.pane }]}>{stops ? '■' : '↑'}</Text>
        </Pressable>
      </GlassView>
    </View>
  )
}

const styles = StyleSheet.create({
  outer: { paddingHorizontal: 12 },
  box: { flexDirection: 'row', alignItems: 'flex-end', borderRadius: 24, paddingLeft: 16, paddingRight: 7, overflow: 'hidden' },
  input: { flex: 1, fontSize: 17, lineHeight: 22, maxHeight: 180, paddingTop: 13, paddingBottom: 13 },
  button: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginVertical: 7 },
  symbol: { fontSize: 18, fontWeight: '700' }
})
