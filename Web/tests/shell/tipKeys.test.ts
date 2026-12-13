/** A tip's key read back for `aria-keyshortcuts` (src/features/shell/tipKeys.ts). */
import { describe, expect, it } from 'vitest'
import { combosOf, shortcuts, withShortcut } from '@/features/shell/keyboard'
import { ariaCombo, tipShortcut } from '@/features/shell/tipKeys'

describe('tipShortcut', () => {
  it('reads back the key a tip names, as ARIA writes it', () => {
    expect(tipShortcut(withShortcut('Search', 'search', true), true)).toBe('Meta+K')
    expect(tipShortcut(withShortcut('Search', 'search', false), false)).toBe('Control+K')
    expect(tipShortcut(withShortcut('Collapse Sidebar', 'toggleSidebar', true), true)).toBe(ariaCombo(combosOf(shortcuts.toggleSidebar, true)[0]!))
    expect(tipShortcut(withShortcut('Settings', 'settings', false), false)).toBe(ariaCombo(combosOf(shortcuts.settings, false)[0]!))
  })

  it('finds none in a tip that names no key', () => {
    expect(tipShortcut('This gateway can’t send files back', true)).toBeNull()
    expect(tipShortcut('Open notes (draft)', true)).toBeNull()
  })
})
