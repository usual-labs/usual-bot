/** Settings-style pages: groups of rows on a quiet background, as iOS's own Settings has them. */
import { Children, Fragment, type ReactNode, type Ref } from 'react'
import { ActivityIndicator, Linking, Pressable, ScrollView, type ScrollViewProps, StyleSheet, Switch, Text, TextInput, type TextInputProps, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { separator } from '@/components/menu'
import { useSync } from '@/features/settings/useSync'
import type { SyncedId } from '@/model/settings/syncedList'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { Menu, type MenuEntry } from './Menu'
import { type Icon, symbolOf } from './symbols'

/** How far down pages open: only `demo/look.ts` moves it, to see a page that's scrolled. */
export const pagesOpen: { at?: { x: number; y: number } } = {}

export function PageScroll({ children, ref, ...props }: ScrollViewProps & { ref?: Ref<ScrollView> }) {
  const theme = useTheme()
  return (
    <KeyboardAwareScrollView ref={ref as never} style={{ flex: 1, backgroundColor: theme.window }} contentContainerStyle={styles.page} contentInsetAdjustmentBehavior="automatic" keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" bottomOffset={24} contentOffset={pagesOpen.at} {...props}>
      {children}
    </KeyboardAwareScrollView>
  )
}

/** Rows together, with a line between each, a heading over them and what to know under them. */
export function Group({ title, footer, children, trailing }: { title?: string; footer?: ReactNode; children?: ReactNode; trailing?: ReactNode }) {
  const theme = useTheme()
  const rows = Children.toArray(children).filter(Boolean)
  return (
    <View style={styles.group}>
      {(title || trailing) && (
        <View style={styles.heading}>
          <Text style={[styles.title, { color: theme.secondary }]} accessibilityRole="header">
            {title}
          </Text>
          {trailing}
        </View>
      )}
      {rows.length > 0 && (
        <View style={[styles.rows, { backgroundColor: theme.group }]}>
          {rows.map((row, index) => (
            <Fragment key={index}>
              {index > 0 && <View style={[styles.line, { backgroundColor: theme.border }]} />}
              {row}
            </Fragment>
          ))}
        </View>
      )}
      {typeof footer === 'string' ? <Text style={[styles.footer, { color: theme.secondary }]}>{footer}</Text> : footer ? <View style={styles.footing}>{footer}</View> : null}
    </View>
  )
}

export interface RowProps {
  label: string
  /** After the label: it's the same on all your devices. */
  isSynced?: boolean
  /** Under the label. */
  detail?: ReactNode
  /** At the end. */
  value?: ReactNode
  icon?: Icon
  symbol?: string
  leading?: ReactNode
  trailing?: ReactNode
  onPress?: () => void
  /** It opens another page. */
  opens?: boolean
  isOn?: boolean
  tone?: 'ink' | 'danger' | 'accent' | 'needsYou'
  /** The label's own colour: a Bot's name in a room. */
  labelColor?: string
  disabled?: boolean
  isBusy?: boolean
  detailLines?: number
  /** VoiceOver's, when the row's own words don't say it. */
  speech?: string
  hint?: string
}

export function Row({ label, isSynced = false, detail, value, icon, symbol = symbolOf(icon), leading, trailing, onPress, opens = false, isOn, tone = 'ink', labelColor, disabled = false, isBusy = false, detailLines, speech, hint }: RowProps) {
  const theme = useTheme()
  const color = tone === 'danger' ? theme.danger : tone === 'accent' ? theme.accent : tone === 'needsYou' ? theme.needsYouInk : theme.ink
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || !onPress}
      accessible={trailing === undefined || onPress !== undefined}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={speech}
      accessibilityHint={hint}
      accessibilityState={{ disabled: disabled && onPress !== undefined, selected: isOn, busy: isBusy }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.selection }, disabled && styles.off]}
    >
      {leading ?? (symbol ? <Symbol name={symbol} size={21} color={tone === 'ink' ? theme.secondary : color} /> : null)}
      <View style={styles.words}>
        <View style={styles.name}>
          <Text style={[styles.label, styles.named, { color: labelColor ?? color }]}>{label}</Text>
          {isSynced && <Symbol name="macbook.and.iphone" size={17} color={theme.secondary} />}
        </View>
        {detail !== undefined && detail !== null && detail !== '' && (typeof detail === 'string' ? <Text numberOfLines={detailLines} style={[styles.detail, { color: theme.secondary }]}>{detail}</Text> : detail)}
      </View>
      {value !== undefined && value !== null && (typeof value === 'string' || typeof value === 'number' ? <Text selectable={!onPress} style={[styles.value, { color: theme.secondary }]}>{value}</Text> : value)}
      {trailing}
      {isBusy && <ActivityIndicator />}
      {isOn && <Symbol name="checkmark" size={17} color={theme.ink} />}
      {opens && <Symbol name="chevron.right" size={13} color={theme.secondary} />}
    </Pressable>
  )
}

/** React Native puts a switch at the top of its row. */
export const middle = { alignSelf: 'center' } as const
/** For what scrolls sideways among other things: React Native lets it take any height there is, and a table's card once came out 1,595 points tall. */
export const asTallAsInside = { flexGrow: 0, flexShrink: 0 } as const

/** `sync`: touch and hold to have it the same on all your devices. */
export function Toggle({ label, detail, isOn, onChange, disabled = false, sync }: { label: string; detail?: ReactNode; isOn: boolean; onChange: (isOn: boolean) => void; disabled?: boolean; sync?: SyncedId }) {
  const theme = useTheme()
  const syncing = useSync(sync)
  const speech = syncing?.isSynced ? `${label}, ${syncedSpeech}` : label
  const row = <Row label={label} isSynced={syncing?.isSynced} detail={detail} disabled={disabled} trailing={<Switch style={middle} value={isOn} onValueChange={onChange} disabled={disabled} accessibilityLabel={speech} />} />
  if (!syncing) return row
  return (
    <Menu entries={syncing.entries} holds corner={12} style={{ backgroundColor: theme.group }}>
      {row}
    </Menu>
  )
}

const syncedSpeech = 'synced'

export interface Option<T extends string> {
  value: T
  label: string
  detail?: string
}

/** One of a few, in iOS's menu. */
export function Picker<T extends string>({ label, detail, value, options, onChange, disabled = false, placeholder = 'Choose', sync }: { label: string; /** The menu also has it the same on all your devices. */ sync?: SyncedId; detail?: ReactNode; value: T | null; options: Array<Option<T>>; onChange: (value: T) => void; disabled?: boolean; placeholder?: string }) {
  const theme = useTheme()
  const syncing = useSync(sync)
  const chosen = options.find((option) => option.value === value)?.label ?? placeholder
  const entries: MenuEntry[] = options.map((option) => ({ kind: 'item', label: option.label, detail: option.detail, checked: option.value === value, onSelect: () => onChange(option.value) }))
  if (syncing) entries.push(separator, ...syncing.entries)
  return (
    <Menu entries={entries} label={`${label}, ${chosen}${syncing?.isSynced ? `, ${syncedSpeech}` : ''}`} disabled={disabled}>
      <Row label={label} isSynced={syncing?.isSynced} detail={detail} disabled={disabled} value={chosen} trailing={<Symbol name="chevron.up.chevron.down" size={13} color={theme.secondary} />} />
    </Menu>
  )
}

/** What's going on, or what went wrong, as a row. */
export function Note({ children, tone = 'secondary' }: { children: ReactNode; tone?: 'ink' | 'secondary' | 'danger' | 'needsYou' }) {
  const theme = useTheme()
  const color = tone === 'ink' ? theme.ink : tone === 'danger' ? theme.danger : tone === 'needsYou' ? theme.needsYouInk : theme.secondary
  return (
    <Text style={[styles.note, { color }]} accessibilityRole={tone === 'danger' ? 'alert' : 'text'}>
      {children}
    </Text>
  )
}

/** The same words outside a group, under one. */
export function Foot({ children, tone = 'secondary' }: { children: ReactNode; tone?: 'secondary' | 'danger' | 'needsYou' }) {
  const theme = useTheme()
  return (
    <Text style={[styles.foot, { color: tone === 'danger' ? theme.danger : tone === 'needsYou' ? theme.needsYouInk : theme.secondary }]} accessibilityRole={tone === 'danger' ? 'alert' : 'text'}>
      {children}
    </Text>
  )
}

export function Busy({ label }: { label: string }) {
  const theme = useTheme()
  return (
    <View style={styles.row} accessible accessibilityLabel={label}>
      <ActivityIndicator />
      <Text style={[styles.label, { color: theme.secondary }]}>{label}</Text>
    </View>
  )
}

export function LinkRow({ label, detail, href, symbol }: { label: string; detail?: string; href: string; symbol?: string }) {
  const theme = useTheme()
  return <Row label={label} detail={detail} symbol={symbol} onPress={() => void Linking.openURL(href)} hint="Opens in your browser" trailing={<Symbol name="arrow.up.right" size={13} color={theme.secondary} />} />
}

/** Something to type, as a row. */
export function TextRow({ label, isHidden = false, ...input }: TextInputProps & { label: string; /** VoiceOver says the label and the row shows only what's typed. */ isHidden?: boolean }) {
  const theme = useTheme()
  return (
    <View style={[styles.row, input.multiline && styles.tall]}>
      {!isHidden && <Text style={[styles.label, styles.short, { color: theme.ink }]}>{label}</Text>}
      <TextInput accessibilityLabel={label} placeholderTextColor={theme.secondary} autoCapitalize="none" autoCorrect={false} {...input} style={[styles.input, { color: theme.ink }, !isHidden && !input.multiline && styles.trailing, input.multiline && styles.many, input.style]} />
    </View>
  )
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 24, paddingBottom: 48 },
  group: { gap: 7 },
  heading: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 16 },
  title: { flex: 1, fontSize: 15, fontWeight: '500' },
  rows: { borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden' },
  line: { height: StyleSheet.hairlineWidth, marginLeft: 16 },
  footer: { fontSize: 13, lineHeight: 18, paddingHorizontal: 16 },
  footing: { paddingHorizontal: 16, gap: 4 },
  row: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 11 },
  off: { opacity: 0.5 },
  words: { flex: 1, gap: 2 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  named: { flexShrink: 1 },
  label: { fontSize: 17, lineHeight: 22 },
  short: { flexShrink: 0 },
  detail: { fontSize: 14, lineHeight: 19 },
  value: { fontSize: 17, lineHeight: 22, flexShrink: 1, maxWidth: '62%', textAlign: 'right' },
  note: { fontSize: 15, lineHeight: 20, paddingHorizontal: 16, paddingVertical: 13 },
  foot: { fontSize: 13, lineHeight: 18 },
  input: { flex: 1, fontSize: 17, paddingVertical: 0 },
  trailing: { textAlign: 'right' },
  tall: { alignItems: 'flex-start', flexDirection: 'column' },
  many: { alignSelf: 'stretch', minHeight: 88, textAlignVertical: 'top' }
})
