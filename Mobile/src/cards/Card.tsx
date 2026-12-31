/** What a chat or a room waits on you for: the frame its cards share, and what's in them. */
import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { PlainButton } from '../Controls'
import { LeadSymbol, Symbol } from '../Symbol'
import { useTheme } from '../theme'

export function Card({ title, symbol, isCalm = false, dismiss, children }: { title: string; symbol: string; /** Nothing waits on you. */ isCalm?: boolean; dismiss?: { label: string; run: () => void }; children?: ReactNode }) {
  const theme = useTheme()
  return (
    <View style={[styles.card, { backgroundColor: theme.floating, borderColor: theme.border }]}>
      <View style={styles.top}>
        <LeadSymbol name={symbol} size={18} line={22} color={isCalm ? theme.secondary : theme.needsYouInk} />
        <Text style={[styles.title, { color: theme.ink }]} accessibilityRole="header">
          {title}
        </Text>
        {dismiss && (
          <PlainButton onPress={dismiss.run} accessibilityRole="button" accessibilityLabel={dismiss.label} hitSlop={15}>
            <Symbol name="xmark" size={15} color={theme.secondary} />
          </PlainButton>
        )}
      </View>
      {children}
    </View>
  )
}

export function Words({ children, tone = 'ink', lines }: { children: ReactNode; tone?: 'ink' | 'secondary' | 'danger' | 'needsYou'; lines?: number }) {
  const theme = useTheme()
  const color = tone === 'ink' ? theme.ink : tone === 'danger' ? theme.danger : tone === 'needsYou' ? theme.needsYouInk : theme.secondary
  return (
    <Text numberOfLines={lines} selectable={tone === 'ink' && lines === undefined} style={[tone === 'ink' ? styles.words : styles.quiet, { color }]} accessibilityRole={tone === 'danger' ? 'alert' : undefined}>
      {children}
    </Text>
  )
}

export function CodeBox({ children }: { children: string }) {
  const theme = useTheme()
  return (
    <Text selectable style={[styles.code, { color: theme.ink, backgroundColor: theme.codeFill, borderColor: theme.border }]}>
      {children}
    </Text>
  )
}

/** Two answers side by side, sharing the width. */
export const Side = ({ children }: { children: ReactNode }) => <View style={styles.side}>{children}</View>

export const Reconnecting = () => <Words tone="secondary">Reconnecting to the gateway. You can answer once it’s back.</Words>

const styles = StyleSheet.create({
  // About the buttons' 14 and the space round them, so the two corners curve together.
  card: { borderWidth: 1, borderRadius: 28, borderCurve: 'continuous', padding: 16, gap: 12, marginTop: 12 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, marginTop: -2 },
  title: { flex: 1, fontSize: 17, lineHeight: 22, fontWeight: '600' },
  words: { fontSize: 16, lineHeight: 22 },
  quiet: { fontSize: 14, lineHeight: 19 },
  code: { fontFamily: 'Menlo', fontSize: 13, lineHeight: 18, borderWidth: 1, borderRadius: 12, padding: 12, overflow: 'hidden' },
  side: { flexDirection: 'row', gap: 10 }
})
