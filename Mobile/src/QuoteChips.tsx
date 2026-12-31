import { type ComponentRef, useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { quoteReply } from '@/features/composer/quotes'
import type { DraftQuote } from '@/model/drafts'
import { PlainButton } from './Controls'
import { Symbol } from './Symbol'
import { useTheme } from './theme'

/** A reply was asked for, and which quote it went to. Counted, because one already waiting adds none. */
export type Asked = { count: number; index: number }

/** What you're replying to, over what you write, oldest first. Past four they scroll. */
export function QuoteChips({ quotes, asked, onChange }: { quotes: DraftQuote[]; asked: Asked; onChange: (quotes: DraftQuote[]) => void }) {
  const theme = useTheme()
  const list = useRef<ComponentRef<typeof ScrollView>>(null)
  /** The one the last reply went to, outlined for a moment: quotes left from before sit above it. */
  const [lit, setLit] = useState<number | null>(null)
  useEffect(() => {
    if (asked.count === 0) return
    setLit(asked.index)
    const later = setTimeout(() => setLit(null), 1500)
    return () => clearTimeout(later)
  }, [asked])

  return (
    <ScrollView ref={list} style={styles.list} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled" alwaysBounceVertical={false} onContentSizeChange={() => list.current?.scrollTo({ y: Math.max(0, asked.index - 3) * 38 })}>
      {quotes.map((quote, index) => (
        <View key={`${quote.author}:${quote.excerpt}`} style={[styles.chip, { backgroundColor: theme.chip, borderColor: lit === index ? theme.ink : 'transparent' }]}>
          <View style={styles.words}>
            <Text style={{ fontSize: 13, color: theme.secondary }} numberOfLines={1}>
              {quote.author}: {quote.excerpt}
            </Text>
            {quoteReply(quote) !== '' && (
              <Text style={{ fontSize: 13, color: theme.ink }} numberOfLines={1}>
                {quoteReply(quote)}
              </Text>
            )}
          </View>
          <PlainButton onPress={() => onChange(quotes.filter((other) => other !== quote))} accessibilityRole="button" accessibilityLabel={`Don’t reply to ${quote.author}`} hitSlop={{ top: 5, bottom: 5, left: 10, right: 8 }} style={styles.drop}>
            <Symbol name="xmark" size={11} color={theme.secondary} />
          </PlainButton>
        </View>
      ))}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  list: { flexGrow: 0, maxHeight: 168 },
  chips: { gap: 4, paddingTop: 8, paddingHorizontal: 8 },
  chip: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 16, borderWidth: 1.5, paddingLeft: 11, paddingRight: 4 },
  words: { flex: 1, gap: 2, paddingVertical: 6 },
  drop: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' }
})
