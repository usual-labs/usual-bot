/** What the bars over the message box share: how one looks, one that opens, and the strip that keeps all but the first folded. */
import { type ReactNode, useEffect, useState } from 'react'
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native'
import { type ComposerBar, orderedBars } from '@/features/composer/ComposerBars'
import { PlainButton } from '../../Controls'
import { Symbol } from '../../Symbol'
import { useTheme } from '../../theme'

export type Lead = { symbol: string; tone?: 'needsYou' | 'danger' | 'online' } | 'busy' | 'working'

/** One line or two: what it is, its words, and what you can do about it. */
export function Bar({ lead, words, spoken, lines = 3, onPress, children }: { lead: Lead; words: string; spoken?: string; lines?: number; /** A tap on the words does what the button after them does, which is what VoiceOver says. */ onPress?: () => void; children?: ReactNode }) {
  const theme = useTheme()
  return (
    <View style={[styles.bar, styles.row, { backgroundColor: theme.floating, borderColor: theme.border }]}>
      <LeadMark lead={lead} />
      <Text numberOfLines={lines} onPress={onPress} accessibilityRole="text" accessibilityLabel={spoken} accessibilityLiveRegion="polite" style={[styles.words, { color: theme.ink }]}>
        {words}
      </Text>
      {children}
    </View>
  )
}

/** A bar that opens on a tap. `aside` is beside its words while it's closed, and `button` stays. */
export function OpeningBar({ lead, title, words, aside, spoken, hint, button, startsOpen = false, children }: { lead: Lead; startsOpen?: boolean; title?: string; words?: string; aside?: string | null; spoken: string; hint: string; button?: ReactNode; children: ReactNode }) {
  const theme = useTheme()
  const [isOpen, setOpen] = useState(startsOpen)
  return (
    <View style={[styles.bar, { backgroundColor: theme.floating, borderColor: theme.border }]}>
      <View style={styles.row}>
        <PlainButton onPress={() => setOpen(!isOpen)} accessibilityRole="button" accessibilityLabel={spoken} accessibilityHint={hint} accessibilityState={{ expanded: isOpen }} hitSlop={6} style={styles.head}>
          <LeadMark lead={lead} />
          {title && <Text style={[styles.title, { color: theme.ink }]}>{title}</Text>}
          {/* Open, what's under it says the words in full. */}
          <Text numberOfLines={1} style={[styles.words, { color: title ? theme.secondary : theme.ink }]}>
            {isOpen && title ? '' : words}
          </Text>
          {!isOpen && aside && <Text style={[styles.aside, { color: theme.secondary }]}>{aside}</Text>}
          <Symbol name={isOpen ? 'chevron.down' : 'chevron.up'} size={12} color={theme.secondary} />
        </PlainButton>
        {!isOpen && button}
      </View>
      {isOpen && (
        <ScrollView style={styles.opened} contentContainerStyle={styles.inside} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      )}
    </View>
  )
}

function LeadMark({ lead }: { lead: Lead }) {
  const theme = useTheme()
  if (lead === 'busy') return <ActivityIndicator size="small" style={styles.busy} />
  if (lead === 'working') return <View style={[styles.dot, { backgroundColor: theme.online }]} />
  const color = lead.tone === 'needsYou' ? theme.needsYouInk : lead.tone === 'danger' ? theme.danger : lead.tone === 'online' ? theme.online : theme.secondary
  return <Symbol name={lead.symbol} size={15} color={color} />
}

export function BarAction({ title, label, hint, disabled = false, onPress }: { title: string; label?: string; hint?: string; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <PlainButton onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label ?? title} accessibilityHint={hint} accessibilityState={{ disabled }} hitSlop={10}>
      <Text style={{ color: theme.ink, fontSize: 14, fontWeight: '600', opacity: disabled ? 0.4 : 1 }}>{title}</Text>
    </PlainButton>
  )
}

export function BarIcon({ symbol, label, hint, disabled = false, onPress }: { symbol: string; label: string; hint?: string; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <PlainButton onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ disabled }} hitSlop={6} style={[styles.icon, { opacity: disabled ? 0.35 : 1 }]}>
      <Symbol name={symbol} size={15} color={theme.secondary} />
    </PlainButton>
  )
}

export function Quiet({ children, tone = 'secondary' }: { children: ReactNode; tone?: 'secondary' | 'danger' }) {
  const theme = useTheme()
  return <Text style={{ color: tone === 'danger' ? theme.danger : theme.secondary, fontSize: 13, lineHeight: 18 }}>{children}</Text>
}

/** The most important bar in full, and "+N" for the rest over it, the next most important nearest. */
export function BarStrip({ bars }: { bars: readonly ComposerBar[] }) {
  const theme = useTheme()
  const [isOpen, setOpen] = useState(false)
  const isSeveral = bars.length > 1
  useEffect(() => {
    if (!isSeveral) setOpen(false)
  }, [isSeveral])
  const [first, ...rest] = orderedBars(bars, true)
  if (!first) return null
  return (
    <View style={styles.strip}>
      {isOpen && isSeveral && (
        <ScrollView style={styles.rest} contentContainerStyle={styles.stack} keyboardShouldPersistTaps="handled">
          {[...rest].reverse().map((bar) => (
            <View key={bar.key}>{bar.node}</View>
          ))}
        </ScrollView>
      )}
      <View style={styles.front}>
        <View key={first.key} style={styles.first}>
          {first.node}
        </View>
        {isSeveral && (
          <PlainButton
            onPress={() => setOpen(!isOpen)}
            accessibilityRole="button"
            accessibilityLabel={isOpen ? 'Show fewer' : `${rest.length} more`}
            accessibilityHint={isOpen ? 'Hides the other bars above the message box' : 'Shows the other bars above the message box'}
            accessibilityState={{ expanded: isOpen }}
            style={[styles.more, { backgroundColor: theme.floating, borderColor: theme.border }]}
          >
            {isOpen ? <Symbol name="chevron.down" size={13} color={theme.ink} /> : <Text style={{ color: theme.ink, fontSize: 14, fontWeight: '600' }}>+{rest.length}</Text>}
          </PlainButton>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  bar: { borderWidth: 1, borderRadius: 19, borderCurve: 'continuous', paddingHorizontal: 13, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 38, paddingVertical: 7 },
  head: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9 },
  words: { flex: 1, fontSize: 14, lineHeight: 19 },
  title: { fontSize: 14, fontWeight: '600' },
  aside: { fontSize: 13, fontVariant: ['tabular-nums'] },
  busy: { transform: [{ scale: 0.75 }], marginHorizontal: -3 },
  dot: { width: 9, height: 9, borderRadius: 5, marginHorizontal: 3 },
  icon: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  opened: { maxHeight: 220, marginHorizontal: -13 },
  inside: { gap: 9, paddingHorizontal: 13, paddingBottom: 11 },
  strip: { gap: 6, marginHorizontal: 12, marginBottom: 6 },
  rest: { maxHeight: 260 },
  stack: { gap: 6 },
  front: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  first: { flex: 1 },
  more: { minWidth: 44, height: 38, borderRadius: 19, borderWidth: 1, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' }
})
