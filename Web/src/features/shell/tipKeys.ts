/**
 * The keys a tooltip names, for the control's `aria-keyshortcuts`: "Search (⌘K)" is `Meta+K`. Tips
 * name their key with `withShortcut`, so reading it back keeps every tip's key heard without each
 * button saying it again.
 */
import { type Combo, combosOf, formatCombo, isAppleKeyboard, shortcuts, type ShortcutSpec } from './keyboard'

const ariaNames: Record<string, string> = { arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight', enter: 'Enter', space: 'Space', escape: 'Escape' }

/** A combo as ARIA writes it: "Control+Meta+N". */
export function ariaCombo(combo: Combo): string {
  const key = ariaNames[combo.key] ?? (combo.key.length === 1 ? combo.key.toUpperCase() : combo.key)
  return [combo.ctrl && 'Control', combo.alt && 'Alt', combo.shift && 'Shift', combo.meta && 'Meta', key].filter(Boolean).join('+')
}

/** The ARIA keys of the shortcut a tip ends with in brackets, or null when it names none. */
export function tipShortcut(text: string, apple = isAppleKeyboard()): string | null {
  const shown = /\(([^()]+)\)$/.exec(text.trim())?.[1]
  if (!shown) return null
  for (const spec of Object.values(shortcuts) as ShortcutSpec[]) {
    const combo = combosOf(spec, apple).find((each) => formatCombo(each, apple) === shown)
    if (combo) return ariaCombo(combo)
  }
  return null
}
