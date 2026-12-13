/** The web's keys (src/features/shell/keyboard.ts): matching, formatting and ⌥1–9. */
import { describe, expect, it } from 'vitest'
import { chatNumber, combosOf, formatCombo, isAppleKeyboard, isPlain, keyOf, type KeyLike, matches, shortcutLabels, shortcuts, withShortcut } from '@/features/shell/keyboard'

function key(key: string, code: string, modifiers: Partial<Pick<KeyLike, 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>> = {}): KeyLike {
  return { key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...modifiers }
}

describe('keyOf', () => {
  it('reads the key, or the physical key when a modifier changed the character', () => {
    expect(keyOf(key('K', 'KeyK'))).toBe('k')
    expect(keyOf(key(' ', 'Space'))).toBe('space')
    expect(keyOf(key('ArrowUp', 'ArrowUp'))).toBe('arrowup')
    // ⌥N on a Mac types a dead key; the code still says N.
    expect(keyOf(key('Dead', 'KeyN'))).toBe('n')
    expect(keyOf(key('¡', 'Digit1'))).toBe('1')
  })
})

describe('matches', () => {
  it('needs exactly the combo’s modifiers', () => {
    const search = combosOf(shortcuts.search, true)[0]
    expect(matches(search, key('k', 'KeyK', { metaKey: true }))).toBe(true)
    expect(matches(search, key('k', 'KeyK', { metaKey: true, shiftKey: true }))).toBe(false)
    expect(matches(search, key('k', 'KeyK', { ctrlKey: true }))).toBe(false)
  })

  it('takes Ctrl for ⌘ off a Mac, and the Windows key too', () => {
    const [ctrl, meta] = combosOf(shortcuts.search, false)
    expect(matches(ctrl, key('k', 'KeyK', { ctrlKey: true }))).toBe(true)
    expect(matches(meta, key('k', 'KeyK', { metaKey: true }))).toBe(true)
  })

  it('puts ⌃⌘ (Ctrl+Alt elsewhere) where the browser keeps ⌘', () => {
    expect(matches(combosOf(shortcuts.newBot, true)[0], key('n', 'KeyN', { metaKey: true, ctrlKey: true }))).toBe(true)
    expect(matches(combosOf(shortcuts.newBot, true)[0], key('n', 'KeyN', { metaKey: true }))).toBe(false)
    expect(matches(combosOf(shortcuts.newRoom, false)[0], key('N', 'KeyN', { ctrlKey: true, altKey: true, shiftKey: true }))).toBe(true)
  })

  it('matches ? by the character, whatever the layout needs to type it', () => {
    const [question] = combosOf(shortcuts.keyboardShortcuts, true)
    expect(matches(question, key('?', 'Slash', { shiftKey: true }))).toBe(true)
    expect(isPlain(question)).toBe(true)
  })
})

describe('chatNumber', () => {
  it('is ⌥ and a digit by its place on the keyboard', () => {
    expect(chatNumber(key('¡', 'Digit1', { altKey: true }))).toBe(1)
    expect(chatNumber(key('9', 'Digit9', { altKey: true }))).toBe(9)
    expect(chatNumber(key('0', 'Digit0', { altKey: true }))).toBeNull()
    expect(chatNumber(key('1', 'Digit1', { altKey: true, metaKey: true }))).toBeNull()
    expect(chatNumber(key('1', 'Digit1'))).toBeNull()
  })
})

describe('formatCombo', () => {
  it('writes a Mac’s symbols in the Mac’s order, and words elsewhere', () => {
    expect(formatCombo({ key: 'n', meta: true, ctrl: true, shift: true }, true)).toBe('⌃⇧⌘N')
    expect(formatCombo({ key: 'n', ctrl: true, alt: true, shift: true }, false)).toBe('Ctrl+Alt+Shift+N')
    expect(formatCombo({ key: 'space', alt: true }, true)).toBe('⌥Space')
    expect(formatCombo({ key: 'arrowup', alt: true }, false)).toBe('Alt+↑')
  })

  it('lists both keys for the shortcut sheet, and one for the rest', () => {
    expect(shortcutLabels(shortcuts.keyboardShortcuts, true)).toEqual(['?', '⌃⌘/'])
    expect(shortcutLabels(shortcuts.stopReply, true)).toEqual(['⌘.'])
    expect(shortcutLabels(shortcuts.goToChat, false)).toEqual(['Alt+1–9'])
    expect(withShortcut('Search', 'search', true)).toBe('Search (⌘K)')
    expect(withShortcut('Search', 'search', false)).toBe('Search (Ctrl+K)')
  })

  it('knows an Apple keyboard', () => {
    expect(isAppleKeyboard('MacIntel Mozilla/5.0 (Macintosh)')).toBe(true)
    expect(isAppleKeyboard('iPhone')).toBe(true)
    expect(isAppleKeyboard('Win32 Mozilla/5.0 (Windows NT 10.0)')).toBe(false)
    expect(isAppleKeyboard('Linux x86_64')).toBe(false)
  })
})
