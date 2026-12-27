/**
 * Usual Bot Desktop's menu bar (Desktop/src/commands.ts) shows keys the page doesn't register with
 * the menu: the page hears them itself. So each item's key must be the one the page's desktop table
 * listens for, or the menu would show a key that does nothing.
 */
import { describe, expect, it } from 'vitest'
import { pageCommands } from '../../../Desktop/src/commands'
import { type Combo, desktopShortcuts, type ShortcutId } from '@/features/shell/keyboard'

/** An Electron accelerator as the page's combo, on a Mac. */
function comboOf(accelerator: string): Combo {
  const parts = accelerator.split('+')
  const last = parts.pop()!.toLowerCase()
  const key = last === 'up' || last === 'down' ? `arrow${last}` : last
  const has = (name: string) => parts.includes(name)
  return { key, ...(has('CmdOrCtrl') && { meta: true }), ...(has('Ctrl') && { ctrl: true }), ...(has('Alt') && { alt: true }), ...(has('Shift') && { shift: true }) }
}

describe('Usual Bot Desktop’s menu', () => {
  it('names only shortcuts the page has', () => {
    for (const id of Object.keys(pageCommands)) expect(desktopShortcuts, id).toHaveProperty(id)
  })

  it('shows the key the page listens for', () => {
    for (const [id, command] of Object.entries(pageCommands)) {
      if (command.accelerator === undefined) {
        expect(desktopShortcuts[id as ShortcutId].mac, id).toEqual([])
        continue
      }
      const combos = desktopShortcuts[id as ShortcutId].mac.map((combo) => ({ meta: false, ctrl: false, alt: false, shift: false, ...combo }))
      expect(combos, `${id}: ${command.accelerator}`).toContainEqual({ meta: false, ctrl: false, alt: false, shift: false, ...comboOf(command.accelerator) })
    }
  })
})
