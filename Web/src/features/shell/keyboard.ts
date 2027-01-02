/**
 * The Mac app's keyboard shortcuts. Off a Mac, Ctrl stands for ⌘ (the Windows key is the system's): the page
 * runs there only for its own tests, until the app does too. Keep the sheet and the user guide in step.
 */

/** A key and its modifiers on one kind of keyboard. `key` is lowercase: `k`, `1`, `/`, `arrowdown`, `space`… */
export interface Combo {
  key: string
  meta?: boolean
  ctrl?: boolean
  alt?: boolean
  shift?: boolean
}

export type ShortcutSection = 'Essentials' | 'Chat' | 'Side Pane' | 'Navigation' | 'Window' | 'Help'

export interface ShortcutSpec {
  title: string
  section: ShortcutSection
  hint?: string
  /** Every combo that triggers it, the first being the one shown. Empty for keys the menu bar or a feature handles. */
  mac: Combo[]
  other: Combo[]
  /** What the sheet shows instead of the combos, for keys the menu bar or a feature keeps. */
  label?: { mac: string[]; other: string[] }
}

/** ⌘X on a Mac and Ctrl+X elsewhere, with ⇧ or ⌥ too. */
const command = (key: string, more: { shift?: boolean; alt?: boolean } = {}): Pick<ShortcutSpec, 'mac' | 'other'> => ({
  mac: [{ key, meta: true, ...more }],
  other: [{ key, ctrl: true, ...more }]
})
const control = (key: string, shift = false): Pick<ShortcutSpec, 'mac' | 'other'> => ({ mac: [{ key, ctrl: true, shift }], other: [{ key, ctrl: true, shift }] })
const option = (key: string): Pick<ShortcutSpec, 'mac' | 'other'> => ({ mac: [{ key, alt: true }], other: [{ key, alt: true }] })
const shown = (mac: string[], other: string[] = mac): Pick<ShortcutSpec, 'mac' | 'other' | 'label'> => ({ mac: [], other: [], label: { mac, other } })
/** An item in the menu bar that has no key, so the sheet leaves it out. */
const menuOnly: Pick<ShortcutSpec, 'mac' | 'other'> = { mac: [], other: [] }

const table = {
  search: { title: 'Search', section: 'Essentials', ...command('k') },
  newBot: { title: 'New Bot', section: 'Essentials', ...command('n') },
  newRoom: { title: 'New Room', section: 'Essentials', ...command('n', { shift: true }) },
  /** Shown only; the message box sends (Settings › General chooses ↵ or ⌘↵). */
  send: { title: 'Send', section: 'Essentials', hint: '⇧↵ for a new line', ...shown(['↵'], ['Enter']) },
  settings: { title: 'Settings', section: 'Essentials', ...command(',') },
  keyboardShortcuts: { title: 'Keyboard shortcuts', section: 'Essentials', mac: [{ key: '?' }, { key: '/', meta: true }], other: [{ key: '?' }, { key: '/', ctrl: true }] },
  dictate: { title: 'Dictate', section: 'Chat', hint: 'Hold to talk', ...command('d') },
  voiceNote: { title: 'Record a voice note', section: 'Chat', hint: '↵ sends it, Esc pauses', ...command('d', { shift: true }) },
  openEditor: { title: 'Open the draft in the larger editor', section: 'Chat', ...command('e', { alt: true }) },
  replyToSelection: { title: 'Reply to selection', section: 'Chat', ...command('l') },
  findInChat: { title: 'Find in chat', section: 'Chat', hint: '↵ and ⇧↵ go through what it finds', ...command('f') },
  // With a draft, these move through it.
  previousOfYours: { title: 'Your previous message', section: 'Chat', ...option('arrowup') },
  nextOfYours: { title: 'Your next message', section: 'Chat', ...option('arrowdown') },
  findNext: { title: 'Next match, further back', section: 'Chat', hint: 'While finding', ...command('g') },
  findPrevious: { title: 'Match before it', section: 'Chat', hint: 'While finding', ...command('g', { shift: true }) },
  exportChat: { title: 'Export chat', section: 'Chat', ...command('e', { shift: true }) },
  /** Shown only; the message box queues. */
  queue: { title: 'Send when the reply ends', section: 'Chat', ...shown(['⌥↵'], ['Alt+Enter']) },
  stopReply: { title: 'Stop the reply', section: 'Chat', ...command('.') },
  // ⌥⌘S, beside the sidebar's ⌃⌘S.
  togglePane: { title: 'Show or hide the side pane', section: 'Side Pane', mac: [{ key: 's', meta: true, alt: true }], other: [{ key: 'b', ctrl: true, alt: true }] },
  newTab: { title: 'New tab', section: 'Side Pane', ...command('t') },
  closeTab: { title: 'Close tab', section: 'Side Pane', hint: 'While you work in the pane', ...command('w') },
  previousTab: { title: 'Previous tab', section: 'Side Pane', ...command('[', { shift: true }) },
  nextTab: { title: 'Next tab', section: 'Side Pane', ...command(']', { shift: true }) },
  details: { title: 'Profile or room details', section: 'Side Pane', ...command('i') },
  terminal: { title: 'Show or hide the terminal', section: 'Side Pane', mac: [{ key: 'j', meta: true }, { key: '`', ctrl: true }], other: [{ key: 'j', ctrl: true }, { key: '`', ctrl: true }] },
  endCall: { title: 'End a voice call', section: 'Chat', ...command('h', { shift: true }) },
  openInNewWindow: { title: 'Open in a new window', section: 'Chat', ...command('o', { alt: true }) },
  // The Go menu's Back and Forward.
  backForward: { title: 'Back / forward', section: 'Navigation', ...shown(['⌘[', '⌘]'], ['Alt+←', 'Alt+→']) },
  previousChat: { title: 'Previous chat', section: 'Navigation', ...control('tab', true) },
  nextChat: { title: 'Next chat', section: 'Navigation', ...control('tab') },
  goToChat: { title: 'Go to chat', section: 'Navigation', hint: 'Hold ⌘ to see the numbers', ...shown(['⌘1–9'], ['Ctrl+1–9']) },
  // ⌃⌘S, as Finder's and Mail's sidebars.
  toggleSidebar: { title: 'Collapse sidebar', section: 'Navigation', mac: [{ key: 's', meta: true, ctrl: true }], other: [{ key: 's', ctrl: true, alt: true }] },
  library: { title: 'Library', section: 'Navigation', hint: 'Files, images and links from your chats', ...command('l', { shift: true }) },
  routines: { title: 'Every Bot’s routines', section: 'Navigation', ...command('r', { shift: true }) },
  // The View menu's own.
  zoom: { title: 'Zoom in / out', section: 'Window', ...shown(['⌘+', '⌘−'], ['Ctrl++', 'Ctrl+−']) },
  actualSize: { title: 'Actual size', section: 'Window', ...shown(['⌘0'], ['Ctrl+0']) },
  fullScreen: { title: 'Full screen', section: 'Window', ...shown(['⌃⌘F'], ['F11']) },
  markSlowMoment: { title: 'Mark a slow moment', section: 'Help', hint: 'While recording diagnostics', ...command('m', { shift: true }) },
  checkHermes: { title: 'Check Hermes', section: 'Window', ...menuOnly },
  plugins: { title: 'Connect Apps', section: 'Window', ...menuOnly },
  addPhone: { title: 'Add iPhone', section: 'Window', ...menuOnly },
  askHermes: { title: 'Ask Hermes', section: 'Window', ...menuOnly },
  copyChatLink: { title: 'Copy link to chat', section: 'Chat', ...menuOnly },
  bringOver: { title: 'Bring over from another bot', section: 'Window', ...menuOnly },
  unreadOnly: { title: 'Show unread only', section: 'Navigation', ...menuOnly },
  markAllRead: { title: 'Mark all as read', section: 'Navigation', ...menuOnly },
  allowed: { title: 'What you’ve allowed', section: 'Chat', ...menuOnly },
  reportProblem: { title: 'Report a problem', section: 'Window', ...menuOnly }
} satisfies Record<string, ShortcutSpec>

export type ShortcutId = keyof typeof table

/** The app's keys. The menu bar draws its own (Desktop/src/menu.ts) and the page still hears them. */
export const shortcuts: Record<ShortcutId, ShortcutSpec> = table

export const shortcutSections: ShortcutSection[] = ['Essentials', 'Chat', 'Side Pane', 'Navigation', 'Window', 'Help']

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
  // ⇧[ types {.
  BracketLeft: '[',
  BracketRight: ']',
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
export function keyOf(event: Pick<KeyLike, 'key' | 'code'> & { altKey?: boolean }): string {
  const key = event.key
  // With ⌥ held a Mac types another character or a dead key (⌥N is ˜, ⌥1 is ¡), which can still
  // look plain on some layouts: a letter or digit is read from its place instead.
  if (event.altKey) {
    const placed = /^Key([A-Z])$/.exec(event.code)?.[1] ?? /^(?:Digit|Numpad)([0-9])$/.exec(event.code)?.[1]
    if (placed) return placed.toLowerCase()
  }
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

/** What's held with 1 to 9 to open a chat, beside its number: "⌘", or "Ctrl+" off a Mac. */
export function numberKeyLabel(apple = isAppleKeyboard()): string {
  return apple ? '⌘' : 'Ctrl+'
}

/** Whether `event` holds that key alone. */
export function holdsNumberKey(event: Pick<KeyLike, 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>, apple = isAppleKeyboard()): boolean {
  if (event.shiftKey) return false
  return !event.altKey && (apple ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)
}

/** ⌘1 to ⌘9: the chat to open, counting from the pinned ones. */
export function chatNumber(event: KeyLike, apple = isAppleKeyboard()): number | null {
  if (!holdsNumberKey(event, apple)) return null
  const digit = /^Digit([1-9])$/.exec(event.code)?.[1] ?? (/^[1-9]$/.test(event.key) ? event.key : null)
  return digit ? Number(digit) : null
}

/** Whether a shortcut without ⌘, ⌃ or ⌥ would type instead: ? in a message box is a question mark. */
export function isPlain(combo: Combo): boolean {
  return !combo.meta && !combo.ctrl && !combo.alt
}

const macSymbols: Record<string, string> = { arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', enter: '↵', space: 'Space', escape: 'Esc', tab: 'Tab' }
const otherNames: Record<string, string> = { arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', enter: 'Enter', space: 'Space', escape: 'Esc', tab: 'Tab' }

/** "⌘N" on a Mac, "Ctrl+N" elsewhere. */
export function formatCombo(combo: Combo, apple = isAppleKeyboard()): string {
  const key = combo.key === '?' ? '?' : (apple ? macSymbols : otherNames)[combo.key] ?? combo.key.toUpperCase()
  if (apple) return `${combo.ctrl ? '⌃' : ''}${combo.alt ? '⌥' : ''}${combo.shift ? '⇧' : ''}${combo.meta ? '⌘' : ''}${key}`
  return [combo.ctrl && 'Ctrl', combo.meta && 'Win', combo.alt && 'Alt', combo.shift && 'Shift', key].filter(Boolean).join('+')
}

/** The keys the sheet and tooltips show for a shortcut. */
export function shortcutLabels(spec: ShortcutSpec, apple = isAppleKeyboard()): string[] {
  if (spec.label) return apple ? spec.label.mac : spec.label.other
  const combos = combosOf(spec, apple)
  // ? and ⌘/ open the same sheet; both are shown. The terminal's second key isn't.
  return spec === shortcuts.keyboardShortcuts ? combos.map((combo) => formatCombo(combo, apple)) : combos.slice(0, 1).map((combo) => formatCombo(combo, apple))
}

/** "Search (⌘K)", for a button's tooltip. */
export function withShortcut(title: string, id: ShortcutId, apple = isAppleKeyboard()): string {
  const label = shortcutLabels(shortcuts[id], apple)[0]
  return label ? `${title} (${label})` : title
}
