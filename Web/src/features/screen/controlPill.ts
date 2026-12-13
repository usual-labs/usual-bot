/** Port of UsualUI/Screen/ScreenView.swift's `controlPill`: who's in control of a Bot's computer, over its screen. */
import type { PillTone } from '@/features/screen/ScreenParts'
import type { ScreenControl } from '@/model/screen/botScreen'

/**
 * The pill's words and tone. `running`: `false` once Hermes says the computer is off, `null` before
 * it has said. `usingIt`: the Bot's running turn is at the computer now.
 */
export function controlPill(control: ScreenControl, running: boolean | null, usingIt: boolean, name: string): [string, PillTone] {
  // Nobody's in control of a computer that's off; the page says how to turn it on.
  if (running === false) return ['Computer off', 'secondary']
  if (control === 'you') return ['You’re in control', 'danger']
  if (control === 'someoneElse') return ['Someone else is in control', 'needsYou']
  return usingIt ? [`${name} is using it`, 'online'] : [`${name} is in control`, 'secondary']
}
