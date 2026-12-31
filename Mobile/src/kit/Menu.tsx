/**
 * iOS's own menu for the choices the web's menus have (`MenuEntry`), so both say the same things
 * from one list. Under a tap, or a long press with `holds`.
 */
import { type ReactNode, useMemo } from 'react'
import { ActionSheetIOS, Pressable, type StyleProp, View, type ViewStyle } from 'react-native'
import { type MenuEntry, tidy } from '@/components/menu'
import { type NativeMenuItem, NativeMenuView } from '../../modules/native-menu'
import { symbolOf } from './symbols'

export type { MenuEntry }

/**
 * For the `Pressable` inside a menu that `holds`: after half a second, before iOS's menu is up, letting
 * go is no longer a tap. iOS doesn't take the finger from React Native, so it would open what's under the menu.
 */
export const heldForMenu = { delayLongPress: 500, onLongPress: () => {} }

type Chosen = Map<string, () => void>

/** `entries` as iOS's menu takes them: a separator starts a new group, and a note is a line you can't pick. */
export function menuItems(entries: MenuEntry[], chosen: Chosen = new Map(), under = ''): { items: NativeMenuItem[]; chosen: Chosen } {
  const groups: NativeMenuItem[][] = [[]]
  tidy(entries).forEach((entry, index) => {
    const id = `${under}${index}`
    const group = groups[groups.length - 1]!
    if (entry.kind === 'separator') groups.push([])
    else if (entry.kind === 'note') group.push({ id, title: entry.label, isDisabled: true })
    else if (entry.kind === 'sub') group.push({ id, title: entry.label, symbol: symbolOf(entry.icon), isDisabled: entry.disabled, items: menuItems(entry.entries, chosen, `${id}.`).items })
    else if (entry.kind === 'palette') {
      entry.items.forEach(({ glyph, label, checked, onSelect }, place) => {
        chosen.set(`${id}.${place}`, onSelect)
        group.push({ id: `${id}.${place}`, title: glyph === '+' ? label : glyph, isOn: checked })
      })
    } else {
      chosen.set(id, entry.onSelect)
      group.push({ id, title: entry.label, detail: entry.detail ?? entry.does, symbol: symbolOf(entry.icon), isDisabled: entry.disabled, isDestructive: entry.destructive, isOn: entry.checked })
    }
  })
  return { items: groups.length === 1 ? groups[0]! : groups.map((items, index) => ({ id: `${under}group${index}`, title: '', isInline: true, items })), chosen }
}

export function Menu({
  entries,
  title,
  holds = false,
  label,
  hint,
  corner,
  onPress,
  disabled = false,
  style,
  children
}: {
  entries: MenuEntry[]
  title?: string
  /** Opens on a long press; a tap is `onPress`. A `Pressable` inside takes `heldForMenu`. */
  holds?: boolean
  /** What VoiceOver says; without it, what's inside. */
  label?: string
  hint?: string
  /** How round what's lifted under a long press is. */
  corner?: number
  onPress?: () => void
  disabled?: boolean
  style?: StyleProp<ViewStyle>
  children: ReactNode
}) {
  const { items, chosen } = useMemo(() => menuItems(entries), [entries])
  if (disabled || !items.length) return <View style={style}>{children}</View>
  if (NativeMenuView) {
    return (
      <NativeMenuView items={items} title={title} holds={holds} corner={corner} label={label} onChoose={({ nativeEvent }) => chosen.get(nativeEvent.id)?.()} style={style}>
        {children}
      </NativeMenuView>
    )
  }
  const show = () => showSheet(entries, title)
  return (
    <Pressable onPress={holds ? onPress : show} onLongPress={holds ? show : undefined} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} style={style}>
      {children}
    </Pressable>
  )
}

/** The same choices in an action sheet: where there's nothing on screen for a menu to come from. */
export function showSheet(entries: MenuEntry[], title?: string) {
  const notes = entries.flatMap((entry) => (entry.kind === 'note' ? [entry.label] : []))
  const picks = entries.filter((entry) => entry.kind === 'item' || entry.kind === 'sub')
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title,
      message: notes.join('\n') || undefined,
      options: [...picks.map((entry) => (entry.kind === 'item' && entry.checked ? `✓ ${entry.label}` : entry.label)), 'Cancel'],
      cancelButtonIndex: picks.length,
      destructiveButtonIndex: picks.flatMap((entry, index) => (entry.kind === 'item' && entry.destructive ? [index] : [])),
      disabledButtonIndices: picks.flatMap((entry, index) => (entry.disabled ? [index] : []))
    },
    (index) => {
      const pick = picks[index]
      if (pick?.kind === 'item') pick.onSelect()
      else if (pick?.kind === 'sub') showSheet(pick.entries, pick.label)
    }
  )
}
