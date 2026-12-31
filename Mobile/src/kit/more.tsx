/** More rows for settings-style pages: a list on its way, a switch beside what opens, a fact, a bar. */
import { type ReactNode, useState } from 'react'
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native'
import { PlainButton } from '../Controls'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { Menu, type MenuEntry } from './Menu'
import { Busy, middle, Note, Row, type RowProps, Toggle } from './rows'

export interface Loads {
  phase: string
  failure: string | null
}

/** Try Again, held while it does. */
export function TryAgain({ run, title = 'Try Again' }: { run: () => unknown; title?: string }) {
  const [isBusy, setBusy] = useState(false)
  const start = async () => {
    setBusy(true)
    try {
      await run()
    } finally {
      setBusy(false)
    }
  }
  return <Row label={title} tone="accent" isBusy={isBusy} disabled={isBusy} onPress={() => void start()} />
}

/** A group's rows while its list loads, or why it didn't; nothing once it's there. Spread into the group, so each is a row. */
export function unloaded({ phase, failure }: Loads, label: string, retry: () => unknown): ReactNode[] {
  if (phase === 'loading') return [<Busy key="loading" label={label} />]
  if (phase === 'failed') return [<Note key="failure">{failure}</Note>, <TryAgain key="again" run={retry} />]
  return []
}

/** How much of something is used, or left: beside the number that says it, or around a button. */
export function Ring({ share, color, size = 20, width = 3, under }: { share: number; color?: string; size?: number; width?: number; /** Behind it, all the way round. */ under?: string }) {
  const theme = useTheme()
  const fill = color ?? theme.secondary
  const full = Math.min(Math.max(share, 0), 1)
  // Two half circles, each turned as far out of its own side as it's full.
  const arc = [styles.arc, { width: size, height: size, borderRadius: size / 2, borderWidth: width }]
  const half = (isLate: boolean) => (
    <View style={[styles.half, { width: size / 2, height: size }, isLate ? { left: 0 } : { right: 0 }]}>
      <View style={[arc, isLate ? { left: 0 } : { right: 0 }, { borderTopColor: fill, borderRightColor: fill, transform: [{ rotate: `${45 + (isLate ? Math.max(full - 0.5, 0) : Math.min(full, 0.5) - 0.5) * 360}deg` }] }]} />
    </View>
  )
  return (
    <View style={{ width: size, height: size }} pointerEvents="none" accessibilityElementsHidden>
      <View style={[arc, { borderColor: under ?? theme.line }]} />
      {half(false)}
      {half(true)}
    </View>
  )
}

/** Words that open a page, with a switch beside them that doesn't. */
export function SwitchRow({ label, detail, symbol, isOn, onChange, onPress, disabled = false, hint }: { label: string; detail?: ReactNode; symbol?: string; isOn: boolean; onChange: (isOn: boolean) => void; onPress?: () => void; disabled?: boolean; hint?: string }) {
  const theme = useTheme()
  return (
    <View style={styles.row}>
      <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : 'text'} accessibilityHint={hint} style={({ pressed }) => [styles.opens, pressed && styles.pressed]}>
        {symbol && <Symbol name={symbol} size={21} color={theme.secondary} />}
        <View style={styles.words}>
          <Text style={[styles.label, { color: theme.ink }]} numberOfLines={2}>
            {label}
          </Text>
          {typeof detail === 'string' ? detail !== '' && <Text style={[styles.detail, { color: theme.secondary }]}>{detail}</Text> : detail}
        </View>
      </Pressable>
      <Switch style={middle} value={isOn} onValueChange={onChange} disabled={disabled} accessibilityLabel={label} />
    </View>
  )
}

/** A row whose tap shows choices, its value the one that holds. */
export function MenuRow({ entries, title, value, ...row }: Omit<RowProps, 'onPress' | 'opens' | 'trailing' | 'value'> & { entries: MenuEntry[]; title?: string; value: string }) {
  const theme = useTheme()
  return (
    <Menu entries={entries} title={title} label={`${row.label}, ${value}`} hint={row.hint} disabled={row.disabled}>
      <Row {...row} value={value} trailing={<Symbol name="chevron.up.chevron.down" size={13} color={theme.secondary} />} />
    </Menu>
  )
}

/** One of two or three, side by side. */
export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<{ value: T; label: string }>; onChange: (value: T) => void }) {
  const theme = useTheme()
  return (
    <View style={[styles.segments, { backgroundColor: theme.selection }]} accessibilityRole="tablist" accessibilityLabel={label}>
      {options.map((option) => {
        const isOn = option.value === value
        return (
          <PlainButton key={option.value} onPress={() => onChange(option.value)} accessibilityRole="tab" accessibilityState={{ selected: isOn }} style={[styles.segment, isOn && { backgroundColor: theme.group }]}>
            <Text style={{ color: theme.ink, fontSize: 14, fontWeight: isOn ? '600' : '400', textAlign: 'center' }}>{option.label}</Text>
          </PlainButton>
        )
      })}
    </View>
  )
}

const tiles = { orange: '#ff9500', blue: '#007aff', green: '#34c759', gray: '#8e8e93', indigo: '#5856d6', pink: '#ff2d55', teal: '#30b0c7', purple: '#af52de', red: '#ff3b30' }
export type TileColor = keyof typeof tiles

/** A row's icon as iOS's Settings has them: white on a coloured square. */
export function Tile({ symbol, color }: { symbol: string; color: TileColor }) {
  return (
    <View style={[styles.tile, { backgroundColor: tiles[color] }]}>
      <Symbol name={symbol} size={17} color="#ffffff" />
    </View>
  )
}

/** A small button at a row's end. */
export function RowButton({ title, onPress, disabled = false, label, tone = 'accent' }: { title: string; onPress: () => void; disabled?: boolean; label?: string; tone?: 'accent' | 'danger' }) {
  const theme = useTheme()
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={10} accessibilityRole="button" accessibilityLabel={label ?? title} accessibilityState={{ disabled }} style={({ pressed }) => ({ opacity: disabled ? 0.4 : pressed ? 0.6 : 1 })}>
      <Text style={[styles.label, { color: tone === 'danger' ? theme.danger : theme.accent }]}>{title}</Text>
    </Pressable>
  )
}

/** A labelled fact, its words in full under its name. */
export function Fact({ label, children, tone = 'ink', mono = false }: { label: string; children: ReactNode; tone?: 'ink' | 'danger'; mono?: boolean }) {
  const theme = useTheme()
  const isBad = tone === 'danger'
  return (
    <View style={styles.fact} accessible>
      <Text style={[styles.name, { color: isBad ? theme.danger : theme.secondary }]}>{label}</Text>
      {children !== '' && (
        <Text selectable style={[styles.said, mono && styles.mono, { color: isBad ? theme.danger : theme.ink }]}>
          {children}
        </Text>
      )}
    </View>
  )
}

export type Tone = 'ink' | 'secondary' | 'needsYou' | 'danger'

/** Words under a row's label that aren't always grey: what went wrong, or what waits for you. */
export function Said({ children, tone = 'secondary' }: { children: ReactNode; tone?: Tone }) {
  const theme = useTheme()
  return (
    <Text style={[styles.detail, { color: tone === 'danger' ? theme.danger : tone === 'needsYou' ? theme.needsYouInk : tone === 'ink' ? theme.ink : theme.secondary }]} accessibilityRole={tone === 'danger' ? 'alert' : 'text'}>
      {children}
    </Text>
  )
}

export function DoneMark() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Done">
      <Symbol name="checkmark" size={17} color={theme.ink} />
    </View>
  )
}

/** One of a few, each a row of its own with what it means. Spread into a group. */
export function choices<T extends string>({ value, options, onChange }: { value: T; options: Array<{ value: T; label: string; detail: string }>; onChange: (value: T) => void }): ReactNode[] {
  return options.map((option) => <Row key={option.value} label={option.label} detail={option.detail} isOn={option.value === value} onPress={() => onChange(option.value)} />)
}

/** Filled to `share` of its width, from 0 to 1. */
export function Bar({ share, color, height = 6, label, speech }: { share: number; color?: string; height?: number; label?: string; speech?: string }) {
  const theme = useTheme()
  const width = `${Math.min(Math.max(share, 0), 1) * 100}%` as const
  return (
    <View accessible={label !== undefined} accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={speech === undefined ? undefined : { text: speech }} style={{ height, borderRadius: height / 2, overflow: 'hidden', backgroundColor: theme.selection }}>
      <View style={{ width, height, borderRadius: height / 2, backgroundColor: color ?? theme.ink }} />
    </View>
  )
}

/** A gateway on plain http: a key or token would cross the network readable, so it asks each time. */
export function UnencryptedConsent({ allowed, onChange }: { allowed: boolean; onChange: (allowed: boolean) => void }) {
  return (
    <>
      <Note tone="needsYou">This gateway uses plain http, so this could be read on the network. It’s safe only inside a tunnel such as Tailscale.</Note>
      <Toggle label="Send it anyway" isOn={allowed} onChange={onChange} />
    </>
  )
}

const styles = StyleSheet.create({
  arc: { position: 'absolute', borderColor: 'transparent' },
  half: { position: 'absolute', top: 0, overflow: 'hidden' },
  row: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: 16 },
  opens: { flex: 1, minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingVertical: 11 },
  pressed: { opacity: 0.6 },
  words: { flex: 1, gap: 2 },
  label: { fontSize: 17, lineHeight: 22 },
  detail: { fontSize: 14, lineHeight: 19 },
  segments: { flexDirection: 'row', padding: 3, borderRadius: 14, borderCurve: 'continuous' },
  segment: { flex: 1, minHeight: 34, justifyContent: 'center', paddingHorizontal: 6, paddingVertical: 6, borderRadius: 11, borderCurve: 'continuous' },
  tile: { width: 29, height: 29, borderRadius: 7, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  fact: { gap: 3, paddingHorizontal: 16, paddingVertical: 12 },
  name: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  said: { fontSize: 16, lineHeight: 22 },
  mono: { fontFamily: 'Menlo', fontSize: 14, lineHeight: 19 }
})
