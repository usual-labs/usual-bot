import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect'
import * as Haptics from 'expo-haptics'
import { type ComponentRef, useEffect, useRef } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { hasReplies, quotedMessage } from '@/features/composer/quotes'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { DraftEntry } from '@/model/drafts'
import { useModel } from '@/model/observable'
import { type Asked, QuoteChips } from './QuoteChips'
import { useTheme } from './theme'

/** The message box: it grows with what you write, and its button sends, or stops a reply. */
export function MessageBox({ name, thread, draft, asked, onSent }: { name: string; thread: ChatThread; draft: DraftEntry; asked: Asked; onSent: () => void }) {
  const theme = useTheme()
  const { text, quotes } = useModel(draft)
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  const setText = (words: string) => draft.setText(words)
  // Offline, what you send waits here and goes once the chat is back.
  const canSend = (text.trim() !== '' || hasReplies(quotes)) && (thread.canSend || thread.canHold)
  const stops = thread.state.isRunning && !canSend

  // Asking to reply is for typing on.
  useEffect(() => {
    if (asked.count > 0) input.current?.focus()
  }, [asked])

  const press = () => {
    if (stops) return thread.stop()
    if (!canSend) return
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    thread.send(quotedMessage(quotes, text))
    setText('')
    draft.setQuotes([])
    onSent()
  }

  return (
    <View style={styles.outer}>
      <GlassView style={[styles.box, !isLiquidGlassAvailable() && { backgroundColor: theme.floating, borderColor: theme.border, borderWidth: 1 }]} isInteractive>
        {quotes.length > 0 && <QuoteChips quotes={quotes} asked={asked} onChange={(kept) => draft.setQuotes(kept)} />}
        <View style={styles.row}>
          <TextInput
            ref={input}
            style={[styles.input, { color: theme.ink }]}
            value={text}
            onChangeText={setText}
            placeholder={quotes.length > 0 ? 'Reply…' : thread.questionTheBoxAnswers ? `Answer ${name}` : `Message ${name}`}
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
        </View>
      </GlassView>
    </View>
  )
}

const styles = StyleSheet.create({
  outer: { paddingHorizontal: 12 },
  box: { borderRadius: 24, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'flex-end', paddingLeft: 16, paddingRight: 7 },
  input: { flex: 1, fontSize: 17, lineHeight: 22, maxHeight: 180, paddingTop: 13, paddingBottom: 13 },
  button: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginVertical: 7 },
  symbol: { fontSize: 18, fontWeight: '700' }
})
