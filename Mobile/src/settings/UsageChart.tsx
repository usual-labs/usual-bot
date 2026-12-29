/**
 * Tokens per day, stacked by kind, drawn with views. The Simple view has one plain bar a day, for
 * which days were busy. The three colours are the Mac's, checked for colour blindness in light and dark.
 */
import { useState } from 'react'
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native'
import { formatTokens, usageKinds } from '@/features/usage/UsageParts'
import type { UsagePeriod } from '@/model/usage/UsageOverview'
import { dailyUsage, type Tokens, tokenTotal, type UsageDay, type UsageReport } from '@/model/usage/usageReport'
import { useTheme } from '../theme'

type Kind = (typeof usageKinds)[number]['id']

export function useKindColors(): Record<Kind, string> {
  return useColorScheme() === 'dark' ? { reused: '#3987e5', fresh: '#d95926', written: '#199e70' } : { reused: '#2a78d6', fresh: '#eb6834', written: '#1baf7a' }
}

const height = 150
const dayWords = (date: number) => new Date(date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

/** A round top for the scale, and the step of its lines. */
function scale(most: number): { top: number; step: number } {
  const rough = Math.max(most, 1) / 3
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((factor) => factor * power).find((step) => step >= rough) ?? power * 10
  return { top: Math.max(step, Math.ceil(most / step) * step), step }
}

export function UsageChart({ report, period, today, isAdvanced }: { report: UsageReport; period: UsagePeriod; today: number; isAdvanced: boolean }) {
  const theme = useTheme()
  const colors = useKindColors()
  const [chosen, setChosen] = useState<number | null>(null)
  const days = dailyUsage(report, period, today)
  const busiest = days.reduce<UsageDay | null>((best, day) => (tokenTotal(day.tokens) > (best ? tokenTotal(best.tokens) : 0) ? day : best), null)
  const { top, step } = scale(busiest ? tokenTotal(busiest.tokens) : 0)
  const lines = isAdvanced ? Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step) : [0]
  const small = { ...styles.small, color: theme.secondary }
  const shown = days.find((day) => day.date === chosen) ?? null
  const label = (date: number, index: number) => {
    const day = new Date(date)
    if (period === 7) return day.toLocaleDateString(undefined, { weekday: 'short' })
    if (period === 30) return index % 7 === 0 ? day.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : null
    return day.getDate() === 1 ? day.toLocaleDateString(undefined, { month: 'short' }) : null
  }
  const amounts = (tokens: Tokens) => usageKinds.map((kind) => `${kind.title} ${formatTokens(tokens[kind.id])}`).join(', ')
  return (
    <View style={styles.chart}>
      {isAdvanced && (
        <View style={styles.legend} accessible={false}>
          {usageKinds.map((kind) => (
            <View key={kind.id} style={styles.key}>
              <View style={[styles.swatch, { backgroundColor: colors[kind.id] }]} />
              <Text style={small}>{kind.title}</Text>
            </View>
          ))}
        </View>
      )}
      <View style={styles.plot}>
        {lines.map((line) => (
          <View key={line} style={[styles.rule, { bottom: (line / top) * height }]} pointerEvents="none">
            {isAdvanced && <Text style={[small, styles.tick]}>{formatTokens(line)}</Text>}
            <View style={[styles.hair, { backgroundColor: theme.border }]} />
          </View>
        ))}
        <View style={[styles.days, isAdvanced && styles.beside]}>
          {days.map((day) => {
            const total = tokenTotal(day.tokens)
            // Highest first, as they stack downwards here.
            const parts = isAdvanced ? [...usageKinds].reverse().filter((kind) => day.tokens[kind.id] > 0).map((kind) => ({ id: kind.id as string, tokens: day.tokens[kind.id], color: colors[kind.id] })) : total > 0 ? [{ id: 'all', tokens: total, color: theme.ink }] : []
            const isFaded = shown !== null && shown !== day
            return (
              <Pressable key={day.date} style={styles.day} disabled={!isAdvanced} onPress={() => setChosen(chosen === day.date ? null : day.date)} accessible={total > 0} accessibilityLabel={isAdvanced ? `${dayWords(day.date)}: ${amounts(day.tokens)}` : `${dayWords(day.date)}: ${total === tokenTotal(busiest!.tokens) ? 'the busiest day' : `${Math.round((total / tokenTotal(busiest!.tokens)) * 100)}% of the busiest day`}`}>
                <View style={[styles.bar, { opacity: isFaded ? 0.45 : isAdvanced ? 1 : 0.7 }]}>
                  {parts.map((part) => (
                    <View key={part.id} style={{ height: Math.max((part.tokens / top) * height - 1, 1), backgroundColor: part.color }} />
                  ))}
                </View>
              </Pressable>
            )
          })}
        </View>
      </View>
      <View style={[styles.labels, isAdvanced && styles.beside]} accessibilityElementsHidden>
        {days.map((day, index) => (
          <View key={day.date} style={styles.slot}>
            <Text style={[small, styles.under]} numberOfLines={1}>
              {label(day.date, index)}
            </Text>
          </View>
        ))}
      </View>
      {shown ? (
        <Text style={small} accessibilityLiveRegion="polite">
          {dayWords(shown.date)}: {amounts(shown.tokens)}.
        </Text>
      ) : (
        busiest && <Text style={small}>{isAdvanced ? `Busiest day: ${dayWords(busiest.date)}, ${formatTokens(tokenTotal(busiest.tokens))} tokens.` : `Busiest day: ${dayWords(busiest.date)}.`}</Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  chart: { gap: 8, paddingHorizontal: 16, paddingVertical: 14 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 12, height: 3, borderRadius: 2 },
  small: { fontSize: 12, lineHeight: 16 },
  plot: { height: height + 8, justifyContent: 'flex-end' },
  rule: { position: 'absolute', left: 0, right: 0, height: 0, flexDirection: 'row', alignItems: 'center' },
  tick: { width: 38, paddingRight: 6, textAlign: 'right', fontSize: 11 },
  hair: { flex: 1, height: StyleSheet.hairlineWidth },
  days: { flexDirection: 'row', height },
  beside: { marginLeft: 38 },
  day: { flex: 1, height, justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: '80%', maxWidth: 24, gap: 1, borderTopLeftRadius: 4, borderTopRightRadius: 4, overflow: 'hidden' },
  labels: { flexDirection: 'row', height: 16 },
  // Wider than its day: a month's name runs over the days after it.
  slot: { flex: 1, alignItems: 'center', overflow: 'visible' },
  under: { width: 48, textAlign: 'center' }
})
