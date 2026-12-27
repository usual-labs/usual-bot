/** Rows for what iOS has a wheel or a stepper for and this app has no native part for: a time of day and a number. */
import { useState } from 'react'
import { StyleSheet, Text, type TextInputProps, View } from 'react-native'
import { timeOfDay } from '@/model/routines/schedule'
import { useTheme } from '../theme'
import { Menu } from './Menu'
import { TextRow } from './rows'

const two = (number: number) => String(number).padStart(2, '0')

/** Its hour and its minute, each in a menu; a minute between fives stays a choice. */
export function TimeRow({ label, hour, minute, onChange }: { label: string; hour: number; minute: number; onChange: (hour: number, minute: number) => void }) {
  const theme = useTheme()
  const minutes = [...new Set([...Array.from({ length: 12 }, (_, index) => index * 5), minute])].sort((a, b) => a - b)
  const part = (words: string) => (
    <View style={[styles.part, { backgroundColor: theme.selection }]}>
      <Text style={[styles.words, { color: theme.ink }]}>{words}</Text>
    </View>
  )
  return (
    <View style={styles.row}>
      <Text style={[styles.label, { color: theme.ink }]}>{label}</Text>
      <Menu label={`Hour, ${timeOfDay(hour, 0)}`} entries={Array.from({ length: 24 }, (_, value) => ({ kind: 'item', label: timeOfDay(value, 0), checked: value === hour, onSelect: () => onChange(value, minute) }))}>
        {part(two(hour))}
      </Menu>
      <Text style={[styles.words, { color: theme.secondary }]}>:</Text>
      <Menu label={`Minute, ${two(minute)}`} entries={minutes.map((value) => ({ kind: 'item', label: two(value), checked: value === minute, onSelect: () => onChange(hour, value) }))}>
        {part(two(minute))}
      </Menu>
    </View>
  )
}

/** A whole number from 1 to `most`. Typing may pass through blanks; leaving puts back the last good one. */
export function CountRow({ label, value, most = 999, onChange }: { label: string; value: number; most?: number; onChange: (value: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <TextRow
      label={label}
      value={typed ?? String(value)}
      keyboardType="number-pad"
      onChangeText={(text) => {
        setTyped(text)
        const count = Number(text)
        if (Number.isInteger(count) && count >= 1 && count <= most) onChange(count)
      }}
      onBlur={() => setTyped(null)}
    />
  )
}

const styles = StyleSheet.create({
  row: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingVertical: 8 },
  label: { flex: 1, fontSize: 17, lineHeight: 22 },
  part: { minWidth: 44, minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 9, borderCurve: 'continuous', paddingHorizontal: 8 },
  words: { fontSize: 17, fontVariant: ['tabular-nums'] }
})

/** Something secret. iOS offers no saved password for it and keeps none: what goes here is the gateway's. */
export function SecretRow({ label, ...input }: Omit<TextInputProps, 'secureTextEntry'> & { label: string }) {
  return <TextRow label={label} isHidden placeholder={label} spellCheck={false} textContentType="oneTimeCode" autoComplete="off" {...input} secureTextEntry />
}
