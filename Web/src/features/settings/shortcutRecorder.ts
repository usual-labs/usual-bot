/** Port of App/macOS/DesktopSettings.swift's `RecorderButton.record`: a key press as a shortcut for any app. */
import type { DesktopQuickKeyChange } from '@shared/desktopTrials'

export interface PressedKey {
  code: string
  /** What the key types with nothing held, on this keyboard; `undefined` when it can't be told. */
  typed?: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
}

type Combo = Extract<DesktopQuickKeyChange, { to: 'combo' }>

/** Keys by `KeyboardEvent.code`: Electron's name for each, and the one menus show. */
const named: Record<string, [accelerator: string, label: string]> = {
  Enter: ['Return', 'Return'],
  Tab: ['Tab', 'Tab'],
  Space: ['Space', 'Space'],
  Backspace: ['Backspace', '⌫'],
  Delete: ['Delete', '⌦'],
  ArrowLeft: ['Left', '←'],
  ArrowRight: ['Right', '→'],
  ArrowDown: ['Down', '↓'],
  ArrowUp: ['Up', '↑'],
  Home: ['Home', 'Home'],
  End: ['End', 'End'],
  PageUp: ['PageUp', 'Page Up'],
  PageDown: ['PageDown', 'Page Down'],
  Backquote: ['`', '`'],
  Minus: ['-', '-'],
  Equal: ['=', '='],
  BracketLeft: ['[', '['],
  BracketRight: [']', ']'],
  Backslash: ['\\', '\\'],
  Semicolon: [';', ';'],
  Quote: ['\'', '\''],
  Comma: [',', ','],
  Period: ['.', '.'],
  Slash: ['/', '/']
}

const modifiers = /^(?:Control|Alt|Shift|Meta|OS)(?:Left|Right)$|^(?:CapsLock|Fn|FnLock)$/

/** The shortcut, words for why it can't be one, or `null` while only modifiers are down. */
export function shortcutFrom(press: PressedKey): Combo | string | null {
  if (modifiers.test(press.code)) return null
  if (!press.ctrlKey && !press.altKey && !press.metaKey) return 'Include Control, Option or Command in the shortcut.'
  const key = keyOf(press)
  if (!key) return 'Choose a letter, number, arrow or Space with a modifier key.'
  const held = [
    [press.ctrlKey, 'Control', '⌃'],
    [press.altKey, 'Alt', '⌥'],
    [press.shiftKey, 'Shift', '⇧'],
    [press.metaKey, 'Command', '⌘']
  ].filter(([down]) => down)
  return { to: 'combo', accelerator: [...held.map(([, name]) => name), key[0]].join('+'), label: held.map(([, , symbol]) => symbol).join('') + key[1] }
}

/** Electron's key is the place on the keyboard; the label is what's printed there. */
function keyOf({ code, typed }: PressedKey): [string, string] | null {
  const place = /^(?:Key([A-Z])|Digit([0-9])|(F(?:[1-9]|1[0-9]|20)))$/.exec(code)
  const [accelerator, label] = place ? [place[1] ?? place[2] ?? place[3]!, place[1] ?? place[2] ?? place[3]!] : (named[code] ?? [])
  if (!accelerator || !label) return null
  return [accelerator, typed && typed.trim() !== '' && label.length === 1 && !/[←→↑↓⌫⌦]/.test(label) ? typed.toLocaleUpperCase() : label]
}
