/**
 * Port of UsualUI/AppCommands.swift's key equivalents and KeyboardShortcutsSheet.swift's list, with
 * the web's keys: a browser keeps ⌘N, ⌘W, ⌘T, ⌘L, ⌘1–9 and more for itself, so those get others
 * (the inventory's "Mac keyboard shortcuts and web replacements"). On a Mac ⌃⌘ stands where the
 * app had ⌘; elsewhere Ctrl stands for ⌘ (the Windows key is the system's) and Ctrl+Alt for ⌃⌘.
 * Keep this table, the sheet and docs/guides/web.md in step.
 *
 * Usual Bot Desktop (`Desktop/`) has no browser keeping keys, so there the Mac app's own keys apply
 * (`desktopShortcuts`), and its menu bar shows them.
 */
import { isDesktop } from '@/lib/desktop'

/** A key and its modifiers on one kind of keyboard. `key` is lowercase: `k`, `1`, `/`, `arrowdown`, `space`… */
export interface Combo {
  key: string
  meta?: boolean
  ctrl?: boolean
  alt?: boolean
  shift?: boolean
}

export type ShortcutSection = 'Essentials' | 'Chat' | 'Navigation' | 'Window' | 'Help'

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

/** The web's keys. */
export const webShortcuts = {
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
  openEditor: { title: 'Open the draft in the larger editor', section: 'Chat', mac: [{ key: 'e', meta: true, alt: true }], other: [{ key: 'e', ctrl: true, alt: true }] },
  replyToSelection: { title: 'Reply to selection', section: 'Chat', ...appKey('l') },
  // ⌘F is the browser's Find, and ⌃⌘F the Mac's full screen.
  findInChat: { title: 'Find in chat', section: 'Chat', hint: '↵ and ⇧↵ go through what it finds', mac: [{ key: 'f', meta: true, alt: true }], other: [{ key: 'f', ctrl: true, alt: true }] },
  // ⌥↑ and ⌥↓ go from chat to chat on the web, as before; with a draft, these move through it.
  previousOfYours: { title: 'Your previous message', section: 'Chat', mac: [{ key: 'arrowup', alt: true, shift: true }], other: [{ key: 'arrowup', alt: true, shift: true }] },
  nextOfYours: { title: 'Your next message', section: 'Chat', mac: [{ key: 'arrowdown', alt: true, shift: true }], other: [{ key: 'arrowdown', alt: true, shift: true }] },
  // While finding; otherwise ⌘G is the browser's.
  findNext: { title: 'Next match, further back', section: 'Chat', hint: 'While finding', ...primary('g') },
  findPrevious: { title: 'Match before it', section: 'Chat', hint: 'While finding', ...primary('g', true) },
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
  fullScreen: { title: 'Full screen', section: 'Window', hint: 'The browser’s own', ...shown(['⌃⌘F'], ['F11']) },
  // The Mac app's, which a browser keeps (⇧⌘R) or has no use for: only Usual Bot Desktop has a key for them.
  openInNewWindow: { title: 'Open in a new window', section: 'Chat', mac: [], other: [] },
  routines: { title: 'Every Bot’s routines', section: 'Navigation', mac: [], other: [] },
  // Items in Usual Bot Desktop's menu bar that have no key anywhere, so the sheet leaves them out.
  checkHermes: { title: 'Check Hermes', section: 'Window', mac: [], other: [] },
  plugins: { title: 'Plugins', section: 'Window', mac: [], other: [] },
  addPhone: { title: 'Add iPhone', section: 'Window', mac: [], other: [] },
  askHermes: { title: 'Ask Hermes', section: 'Window', mac: [], other: [] },
  copyChatLink: { title: 'Copy link to chat', section: 'Chat', mac: [], other: [] },
  bringOver: { title: 'Bring over from another bot', section: 'Window', mac: [], other: [] },
  unreadOnly: { title: 'Show unread only', section: 'Navigation', mac: [], other: [] },
  markAllRead: { title: 'Mark all as read', section: 'Navigation', mac: [], other: [] },
  allowed: { title: 'What you’ve allowed', section: 'Chat', mac: [], other: [] },
  markSlowMoment: { title: 'Mark a slow moment', section: 'Help', hint: 'While recording diagnostics', mac: [], other: [] },
  reportProblem: { title: 'Report a problem', section: 'Window', mac: [], other: [] }
} satisfies Record<string, ShortcutSpec>

export type ShortcutId = keyof typeof webShortcuts

/** ⌘X on a Mac and Ctrl+X elsewhere, with ⇧ or ⌥ too. */
const appOwn = (key: string, more: { shift?: boolean; alt?: boolean } = {}): Pick<ShortcutSpec, 'mac' | 'other'> => ({
  mac: [{ key, meta: true, ...more }],
  other: [{ key, ctrl: true, ...more }]
})

/**
 * Usual Bot Desktop's keys where they differ from the web's: the Mac app's (UsualUI/AppCommands.swift,
 * KeyboardShortcutsSheet.swift). The app's menu bar draws them; the page still hears the key.
 */
const desktopKeys: Partial<Record<ShortcutId, Partial<ShortcutSpec>>> = {
  newBot: appOwn('n'),
  newRoom: appOwn('n', { shift: true }),
  settings: appOwn(','),
  keyboardShortcuts: { mac: [{ key: '?' }, { key: '/', meta: true }], other: [{ key: '?' }, { key: '/', ctrl: true }] },
  dictate: appOwn('d'),
  replyToSelection: appOwn('l'),
  findInChat: appOwn('f'),
  exportChat: appOwn('e', { shift: true }),
  stopReply: appOwn('.'),
  details: appOwn('i'),
  terminal: { mac: [{ key: 'j', meta: true }, { key: '`', ctrl: true }], other: [{ key: 'j', ctrl: true }, { key: '`', ctrl: true }] },
  endCall: appOwn('h', { shift: true }),
  openInNewWindow: appOwn('o', { alt: true }),
  // The Go menu's Back and Forward.
  backForward: { hint: undefined },
  previousChat: { mac: [{ key: 'tab', ctrl: true, shift: true }], other: [{ key: 'tab', ctrl: true, shift: true }] },
  nextChat: { mac: [{ key: 'tab', ctrl: true }], other: [{ key: 'tab', ctrl: true }] },
  previousOfYours: option('arrowup'),
  nextOfYours: option('arrowdown'),
  goToChat: { hint: 'Hold ⌘ to see the numbers', label: { mac: ['⌘1–9'], other: ['Ctrl+1–9'] } },
  library: appOwn('l', { shift: true }),
  routines: appOwn('r', { shift: true }),
  markSlowMoment: appOwn('m', { shift: true }),
  // The View menu's own.
  zoom: { hint: undefined },
  actualSize: { hint: undefined },
  fullScreen: { hint: undefined, label: { mac: ['⌃⌘F'], other: ['F11'] } }
}

/** The web's table with Usual Bot Desktop's keys. */
export const desktopShortcuts: Record<ShortcutId, ShortcutSpec> = Object.fromEntries(
  Object.entries(webShortcuts).map(([id, spec]) => [id, { ...spec, ...desktopKeys[id as ShortcutId] }])
) as Record<ShortcutId, ShortcutSpec>

/** The keys in use here. */
export const shortcuts: Record<ShortcutId, ShortcutSpec> = isDesktop ? desktopShortcuts : webShortcuts

export const shortcutSections: ShortcutSection[] = ['Essentials', 'Chat', 'Navigation', 'Window', 'Help']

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

/** The shortcut `event` presses, among `ids`. */
export function shortcutFor<Id extends string>(event: KeyLike, specs: Record<Id, ShortcutSpec>, ids: Iterable<Id>, apple = isAppleKeyboard()): Id | null {
  for (const id of ids) if (combosOf(specs[id], apple).some((combo) => matches(combo, event))) return id
  return null
}

/** The key held with 1 to 9 to open a chat: ⌥ on the web (⌘1–9 are the browser's tabs), ⌘ in Usual Bot Desktop as in the Mac app. */
export type NumberKey = 'alt' | 'meta'
export const numberKey: NumberKey = isDesktop ? 'meta' : 'alt'

/** "⌥" or "⌘" beside a chat's number, "Alt+" or "Ctrl+" off a Mac. */
export function numberKeyLabel(apple = isAppleKeyboard(), key: NumberKey = numberKey): string {
  if (key === 'meta') return apple ? '⌘' : 'Ctrl+'
  return apple ? '⌥' : 'Alt+'
}

/** Whether `event` holds the number key alone: ⌘ off a Mac is Ctrl. */
export function holdsNumberKey(event: Pick<KeyLike, 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>, key: NumberKey = numberKey, apple = isAppleKeyboard()): boolean {
  if (event.shiftKey) return false
  if (key === 'alt') return event.altKey && !event.metaKey && !event.ctrlKey
  return !event.altKey && (apple ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)
}

/** ⌥1 to ⌥9 (Alt elsewhere; ⌘ in Usual Bot Desktop): the chat to open, counting from the pinned ones. */
export function chatNumber(event: KeyLike, key: NumberKey = numberKey, apple = isAppleKeyboard()): number | null {
  if (!holdsNumberKey(event, key, apple)) return null
  const digit = /^Digit([1-9])$/.exec(event.code)?.[1] ?? (/^[1-9]$/.test(event.key) ? event.key : null)
  return digit ? Number(digit) : null
}

/** Whether a shortcut without ⌘, ⌃ or ⌥ would type instead: ? in a message box is a question mark. */
export function isPlain(combo: Combo): boolean {
  return !combo.meta && !combo.ctrl && !combo.alt
}

const macSymbols: Record<string, string> = { arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', enter: '↵', space: 'Space', escape: 'Esc', tab: 'Tab' }
const otherNames: Record<string, string> = { arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', enter: 'Enter', space: 'Space', escape: 'Esc', tab: 'Tab' }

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
  return spec.title === webShortcuts.keyboardShortcuts.title ? combos.map((combo) => formatCombo(combo, apple)) : combos.slice(0, 1).map((combo) => formatCombo(combo, apple))
}

/** "Search (⌘K)", for a button's tooltip. */
export function withShortcut(title: string, id: ShortcutId, apple = isAppleKeyboard()): string {
  const label = shortcutLabels(shortcuts[id], apple)[0]
  return label ? `${title} (${label})` : title
}
