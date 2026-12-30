/** The app's keys (src/features/shell/keyboard.ts): matching, formatting and ⌘1–9. */
import { describe, expect, it } from 'vitest'
import { chatNumber, combosOf, formatCombo, isAppleKeyboard, isPlain, keyOf, type KeyLike, matches, numberKeyLabel, shortcutLabels, shortcuts, withShortcut } from '@/features/shell/keyboard'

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

  it('takes Ctrl for ⌘ off a Mac', () => {
    const [ctrl] = combosOf(shortcuts.search, false)
    expect(matches(ctrl, key('k', 'KeyK', { ctrlKey: true }))).toBe(true)
    expect(matches(ctrl, key('k', 'KeyK', { metaKey: true }))).toBe(false)
  })

  it('matches ? by the character, whatever the layout needs to type it', () => {
    const [question] = combosOf(shortcuts.keyboardShortcuts, true)
    expect(matches(question, key('?', 'Slash', { shiftKey: true }))).toBe(true)
    expect(isPlain(question)).toBe(true)
  })
})

describe('the side pane’s keys', () => {
  it('are its own, with ⇧ changing what [ types', () => {
    const is = (id: 'previousTab' | 'nextTab' | 'togglePane' | 'toggleSidebar', pressed: KeyLike) => matches(combosOf(shortcuts[id], true)[0], pressed)
    const previous = key('{', 'BracketLeft', { metaKey: true, shiftKey: true })
    expect([is('previousTab', previous), is('nextTab', key('}', 'BracketRight', { metaKey: true, shiftKey: true }))]).toEqual([true, true])
    // ⌥S types ß.
    const pane = key('ß', 'KeyS', { metaKey: true, altKey: true })
    expect([is('togglePane', pane), is('toggleSidebar', pane)]).toEqual([true, false])
  })
})

describe('chatNumber', () => {
  it('is ⌘ and a digit by its place on the keyboard, and leaves ⌥1–9 alone', () => {
    expect(chatNumber(key('3', 'Digit3', { metaKey: true }), true)).toBe(3)
    expect(chatNumber(key('£', 'Digit3', { altKey: true }), true)).toBeNull()
    expect(chatNumber(key('0', 'Digit0', { metaKey: true }), true)).toBeNull()
    expect(chatNumber(key('3', 'Digit3', { metaKey: true, shiftKey: true }), true)).toBeNull()
    expect(chatNumber(key('3', 'Digit3', { ctrlKey: true }), false)).toBe(3)
    expect(chatNumber(key('1', 'Digit1'), true)).toBeNull()
    expect([numberKeyLabel(true), numberKeyLabel(false)]).toEqual(['⌘', 'Ctrl+'])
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
    expect(shortcutLabels(shortcuts.keyboardShortcuts, true)).toEqual(['?', '⌘/'])
    expect(shortcutLabels(shortcuts.stopReply, true)).toEqual(['⌘.'])
    expect(shortcutLabels(shortcuts.goToChat, false)).toEqual(['Ctrl+1–9'])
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

describe('the table', () => {
  it('never gives two shortcuts the same key', () => {
    for (const apple of [true, false]) {
      const seen = new Map<string, string>()
      for (const [id, spec] of Object.entries(shortcuts)) {
        for (const combo of combosOf(spec, apple)) {
          const name = formatCombo(combo, apple)
          // ? opens the sheet; Tab and the arrows are each one shortcut's.
          expect(seen.get(name), `${name} is ${seen.get(name)}’s and ${id}’s`).toBeUndefined()
          seen.set(name, id)
        }
      }
    }
  })

  it('matches ⌃Tab by its key', () => {
    expect(matches(shortcuts.nextChat.mac[0], key('Tab', 'Tab', { ctrlKey: true }))).toBe(true)
    expect(matches(shortcuts.previousChat.mac[0], key('Tab', 'Tab', { ctrlKey: true, shiftKey: true }))).toBe(true)
  })

})

describe('⌥ in a combo', () => {
  it('reads the key from its place, as ⌥ types another character or a dead key', () => {
    const newWindow = shortcuts.openInNewWindow.mac[0]
    // ⌥⌘O on a US Mac keyboard, and as a dead key.
    expect(matches(newWindow, key('ø', 'KeyO', { altKey: true, metaKey: true }))).toBe(true)
    expect(matches(newWindow, key('Dead', 'KeyO', { altKey: true, metaKey: true }))).toBe(true)
    // A layout where ⌥ still gives a plain-looking letter from another key.
    expect(matches(newWindow, key('o', 'KeyB', { altKey: true, metaKey: true }))).toBe(false)
  })
})
