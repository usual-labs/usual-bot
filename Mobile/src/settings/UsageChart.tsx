/** One plain bar a day, for which days were busy, drawn with views. Background work has no days, so it isn't here. */
import { StyleSheet, Text, View } from 'react-native'
import type { UsagePeriod } from '@/model/usage/UsageOverview'
import { dailyUsage, tokenTotal, type UsageDay, type UsageReport } from '@/model/usage/usageReport'
import { useTheme } from '../theme'

const height = 150
const dayWords = (date: number) => new Date(date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

export function UsageChart({ report, period, today }: { report: UsageReport; period: UsagePeriod; today: number }) {
  const theme = useTheme()
  const days = dailyUsage(report, period, today)
  const busiest = days.reduce<UsageDay | null>((best, day) => (tokenTotal(day.tokens) > (best ? tokenTotal(best.tokens) : 0) ? day : best), null)
  const most = busiest ? tokenTotal(busiest.tokens) : 1
  const small = { ...styles.small, color: theme.secondary }
  const label = (date: number, index: number) => {
    const day = new Date(date)
    if (period === 7) return day.toLocaleDateString(undefined, { weekday: 'short' })
    if (period === 30) return index % 7 === 0 ? day.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : null
    return day.getDate() === 1 ? day.toLocaleDateString(undefined, { month: 'short' }) : null
  }
  return (
    <View style={styles.chart}>
      <View style={[styles.days, { borderColor: theme.border }]}>
        {days.map((day) => {
          const total = tokenTotal(day.tokens)
          return (
            <View key={day.date} style={styles.day} accessible={total > 0} accessibilityLabel={`${dayWords(day.date)}: ${day === busiest ? 'the busiest day' : `${Math.round((total / most) * 100)}% of the busiest day`}`}>
              {total > 0 && <View style={[styles.bar, { height: Math.max((total / most) * height, 1), backgroundColor: theme.ink }]} />}
            </View>
          )
        })}
      </View>
      <View style={styles.labels} accessibilityElementsHidden>
        {days.map((day, index) => (
          <View key={day.date} style={styles.slot}>
            <Text style={[small, styles.under]} numberOfLines={1}>
              {label(day.date, index)}
            </Text>
          </View>
        ))}
      </View>
      {busiest && <Text style={small}>Busiest day: {dayWords(busiest.date)}.</Text>}
    </View>
  )
}

const styles = StyleSheet.create({
  chart: { gap: 8, paddingHorizontal: 16, paddingVertical: 14 },
  small: { fontSize: 12, lineHeight: 16 },
  days: { flexDirection: 'row', height: height + StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  day: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: '80%', maxWidth: 24, borderTopLeftRadius: 4, borderTopRightRadius: 4, opacity: 0.7 },
  labels: { flexDirection: 'row', minHeight: 16 },
  // Wider than its day: a month's name runs over the days after it.
  slot: { flex: 1, alignItems: 'center', overflow: 'visible' },
  under: { width: 48, textAlign: 'center' }
})
