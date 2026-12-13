/**
 * Port of UsualUI/AppCommands.swift's key equivalents and KeyboardShortcutsSheet.swift's list, with
 * the web's keys: a browser keeps ⌘N, ⌘W, ⌘T, ⌘L, ⌘1–9 and more for itself, so those get others
 * (the inventory's "Mac keyboard shortcuts and web replacements"). On a Mac ⌃⌘ stands where the
 * app had ⌘; elsewhere Ctrl stands for ⌘ (the Windows key is the system's) and Ctrl+Alt for ⌃⌘.
 * Keep this table, the sheet and docs/guides/web.md in step.
 */

/** A key and its modifiers on one kind of keyboard. `key` is lowercase: `k`, `1`, `/`, `arrowdown`, `space`… */
export interface Combo {
  key: string
  meta?: boolean
  ctrl?: boolean
  alt?: boolean
  shift?: boolean
}

export type ShortcutSection = 'Essentials' | 'Chat' | 'Navigation' | 'Window'

export interface ShortcutSpec {
  title: string
  section: ShortcutSection
  hint?: string
  /** Every combo that triggers it, the first being the one shown. Empty for keys the browser handles. */
  mac: Combo[]
  other: Combo[]
  /** What the sheet shows instead of the combos, for keys the browser or a feature keeps. */
  label?: { mac: string[]; other: string[] }
  /** Also while typing in a field. Every shortcut with ⌘, ⌃ or ⌥ does; plain keys never do. */
  inFields?: boolean
}

/** ⌘X on a Mac, Ctrl+X (or the Windows key) elsewhere. */
const primary = (key: string, shift = false): Pick<ShortcutSpec, 'mac' | 'other'> => ({
  mac: [{ key, meta: true, shift }],
  other: [
    { key, ctrl: true, shift },
    { key, meta: true, shift }
  ]
})
/** ⌃⌘X on a Mac, Ctrl+Alt+X elsewhere: where the Mac app had ⌘X and the browser keeps it. */
const appKey = (key: string, shift = false): Pick<ShortcutSpec, 'mac' | 'other'> => ({
  mac: [{ key, meta: true, ctrl: true, shift }],
  other: [{ key, ctrl: true, alt: true, shift }]
})
const option = (key: string): Pick<ShortcutSpec, 'mac' | 'other'> => ({ mac: [{ key, alt: true }], other: [{ key, alt: true }] })
const shown = (mac: string[], other: string[] = mac): Pick<ShortcutSpec, 'mac' | 'other' | 'label'> => ({ mac: [], other: [], label: { mac, other } })

export const shortcuts = {
  search: { title: 'Search', section: 'Essentials', ...primary('k') },
  newBot: { title: 'New Bot', section: 'Essentials', ...appKey('n') },
  newRoom: { title: 'New Room', section: 'Essentials', ...appKey('n', true) },
  /** Shown only; the message box sends (Settings › General chooses ↵ or ⌘↵). */
  send: { title: 'Send', section: 'Essentials', hint: '⇧↵ for a new line', ...shown(['↵'], ['Enter']) },
  settings: { title: 'Settings', section: 'Essentials', ...appKey(',') },
  keyboardShortcuts: {
    title: 'Keyboard shortcuts',
    section: 'Essentials',
    mac: [{ key: '?' }, { key: '/', meta: true, ctrl: true }],
    other: [{ key: '?' }, { key: '/', ctrl: true, alt: true }]
  },
  dictate: { title: 'Dictate', section: 'Chat', hint: 'Hold to talk', ...appKey('m') },
  replyToSelection: { title: 'Reply to selection', section: 'Chat', ...appKey('l') },
  // ⌘F is the browser's Find, and ⌃⌘F the Mac's full screen.
  findInChat: { title: 'Find in chat', section: 'Chat', hint: '↵ and ⇧↵ go through what it finds', mac: [{ key: 'f', meta: true, alt: true }], other: [{ key: 'f', ctrl: true, alt: true }] },
  // ⌥↑ and ⌥↓ go from chat to chat on the web, as before; with a draft, these move through it.
  previousOfYours: { title: 'Your previous message', section: 'Chat', mac: [{ key: 'arrowup', alt: true, shift: true }], other: [{ key: 'arrowup', alt: true, shift: true }] },
  nextOfYours: { title: 'Your next message', section: 'Chat', mac: [{ key: 'arrowdown', alt: true, shift: true }], other: [{ key: 'arrowdown', alt: true, shift: true }] },
  exportChat: { title: 'Export chat', section: 'Chat', ...appKey('e', true) },
  /** Shown only; the message box queues. */
  queue: { title: 'Send when the reply ends', section: 'Chat', ...shown(['⌥↵'], ['Alt+Enter']) },
  // Safari keeps ⌘. for Stop Loading only while a page loads; ⌃⌘. is there for when it doesn't let go.
  stopReply: {
    title: 'Stop the reply',
    section: 'Chat',
    mac: [
      { key: '.', meta: true },
      { key: '.', meta: true, ctrl: true }
    ],
    other: [
      { key: '.', ctrl: true },
      { key: '.', ctrl: true, alt: true }
    ]
  },
  details: { title: 'Profile or room details', section: 'Chat', ...appKey('i') },
  terminal: { title: 'Show or hide the terminal', section: 'Chat', mac: [{ key: '`', ctrl: true }], other: [{ key: '`', ctrl: true }] },
  endCall: { title: 'End a voice call', section: 'Chat', ...appKey('h', true) },
  backForward: { title: 'Back / forward', section: 'Navigation', hint: 'The browser’s own', ...shown(['⌘[', '⌘]'], ['Alt+←', 'Alt+→']) },
  previousChat: { title: 'Previous chat', section: 'Navigation', ...option('arrowup') },
  nextChat: { title: 'Next chat', section: 'Navigation', ...option('arrowdown') },
  goToChat: { title: 'Go to chat', section: 'Navigation', hint: 'Hold ⌥ to see the numbers', ...shown(['⌥1–9'], ['Alt+1–9']) },
  toggleSidebar: { title: 'Collapse sidebar', section: 'Navigation', ...appKey('s') },
  library: { title: 'Library', section: 'Navigation', hint: 'Files, images and links from your chats', ...appKey('l', true) },
  zoom: { title: 'Zoom in / out', section: 'Window', hint: 'The browser’s own', ...shown(['⌘+', '⌘−'], ['Ctrl++', 'Ctrl+−']) },
  actualSize: { title: 'Actual size', section: 'Window', hint: 'The browser’s own', ...shown(['⌘0'], ['Ctrl+0']) },
  fullScreen: { title: 'Full screen', section: 'Window', hint: 'The browser’s own', ...shown(['⌃⌘F'], ['F11']) }
} satisfies Record<string, ShortcutSpec>

export type ShortcutId = keyof typeof shortcuts

export const shortcutSections: ShortcutSection[] = ['Essentials', 'Chat', 'Navigation', 'Window']

/** Apple keyboards: the Mac, and an iPad or iPhone with one. */
export function isAppleKeyboard(platform = typeof navigator === 'undefined' ? '' : `${navigator.platform} ${navigator.userAgent}`): boolean {
  return /Mac|iPhone|iPad|iPod/i.test(platform)
}

export interface KeyLike {
  key: string
  code: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}

const codeKeys: Record<string, string> = {
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  IntlBackslash: '`',
  Space: 'space',
  Enter: 'enter',
  Escape: 'escape',
  ArrowUp: 'arrowup',
  ArrowDown: 'arrowdown',
  ArrowLeft: 'arrowleft',
  ArrowRight: 'arrowright'
}

/**
 * The key pressed, lowercase. The character the layout gives, while it's a plain one; ⌥ on a Mac
 * and AltGr elsewhere turn letters into others (⌥K is ˚), so then the key's place says it.
 */
export function keyOf(event: Pick<KeyLike, 'key' | 'code'>): string {
  const key = event.key
  if (key === ' ') return 'space'
  if (key.length === 1 && /[a-z0-9,./`]/i.test(key)) return key.toLowerCase()
  const named = codeKeys[key]
  if (named) return named
  const letter = /^Key([A-Z])$/.exec(event.code)
  if (letter) return letter[1].toLowerCase()
  const digit = /^(?:Digit|Numpad)([0-9])$/.exec(event.code)
  if (digit) return digit[1]
  return codeKeys[event.code] ?? key.toLowerCase()
}

export function matches(combo: Combo, event: KeyLike): boolean {
  if (!!combo.meta !== event.metaKey || !!combo.ctrl !== event.ctrlKey || !!combo.alt !== event.altKey) return false
  // ? is ⇧/ on most layouts and its own key on others: the character says it.
  if (combo.key === '?') return event.key === '?'
  if (!!combo.shift !== event.shiftKey) return false
  return keyOf(event) === combo.key
}

export function combosOf(spec: ShortcutSpec, apple = isAppleKeyboard()): Combo[] {
  return apple ? spec.mac : spec.other
}

/** The shortcut `event` presses, among `ids`. */
export function shortcutFor<Id extends string>(event: KeyLike, specs: Record<Id, ShortcutSpec>, ids: Iterable<Id>, apple = isAppleKeyboard()): Id | null {
  for (const id of ids) if (combosOf(specs[id], apple).some((combo) => matches(combo, event))) return id
  return null
}

/** ⌥1 to ⌥9 (Alt elsewhere): the chat to open, counting from the pinned ones. */
export function chatNumber(event: KeyLike): number | null {
  if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return null
  const digit = /^Digit([1-9])$/.exec(event.code)?.[1] ?? (/^[1-9]$/.test(event.key) ? event.key : null)
  return digit ? Number(digit) : null
}

/** Whether a shortcut without ⌘, ⌃ or ⌥ would type instead: ? in a message box is a question mark. */
export function isPlain(combo: Combo): boolean {
  return !combo.meta && !combo.ctrl && !combo.alt
}

const macSymbols: Record<string, string> = { arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', enter: '↵', space: 'Space', escape: 'Esc' }
const otherNames: Record<string, string> = { arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', enter: 'Enter', space: 'Space', escape: 'Esc' }

/** "⌃⌘N" on a Mac, "Ctrl+Alt+N" elsewhere. */
export function formatCombo(combo: Combo, apple = isAppleKeyboard()): string {
  const key = combo.key === '?' ? '?' : (apple ? macSymbols : otherNames)[combo.key] ?? combo.key.toUpperCase()
  if (apple) return `${combo.ctrl ? '⌃' : ''}${combo.alt ? '⌥' : ''}${combo.shift ? '⇧' : ''}${combo.meta ? '⌘' : ''}${key}`
  return [combo.ctrl && 'Ctrl', combo.meta && 'Win', combo.alt && 'Alt', combo.shift && 'Shift', key].filter(Boolean).join('+')
}

/** The keys the sheet and tooltips show for a shortcut. */
export function shortcutLabels(spec: ShortcutSpec, apple = isAppleKeyboard()): string[] {
  if (spec.label) return apple ? spec.label.mac : spec.label.other
  const combos = combosOf(spec, apple)
  // ? and ⌃⌘/ open the same sheet; both are shown. Stop's second key is a fallback, not shown.
  return spec === shortcuts.keyboardShortcuts ? combos.map((combo) => formatCombo(combo, apple)) : combos.slice(0, 1).map((combo) => formatCombo(combo, apple))
}

/** "Search (⌘K)", for a button's tooltip. */
export function withShortcut(title: string, id: ShortcutId, apple = isAppleKeyboard()): string {
  const label = shortcutLabels(shortcuts[id], apple)[0]
  return label ? `${title} (${label})` : title
}
