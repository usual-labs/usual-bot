/** Push to talk's key in other apps, as the Trials window chose it and the pill names it. */
import { local } from '@/lib/storage'
import type { HoldKeyCode } from '@/model/voice/pushToTalkKey'
import type { DesktopTalkKey } from '@shared/desktopTrials'

export const talkKeyChoices: Array<{ value: DesktopTalkKey; label: string; shortLabel: string; code: HoldKeyCode | null }> = [
  { value: 'rightOption', label: 'Right ⌥ Option', shortLabel: 'Right ⌥', code: 'AltRight' },
  { value: 'rightCommand', label: 'Right ⌘ Command', shortLabel: 'Right ⌘', code: 'MetaRight' },
  { value: 'rightControl', label: 'Right ⌃ Control', shortLabel: 'Right ⌃', code: 'ControlRight' },
  // No page hears Fn, so Settings › General can't offer it.
  { value: 'fn', label: 'Fn (🌐)', shortLabel: 'Fn', code: null }
]

const key = 'desktopTalkKey'

/** The app keeps it too (Desktop/src/settings.ts), for the next launch: this is for the windows to show. */
export const talkKey = {
  get: () => talkKeyChoices.find((choice) => choice.value === local.get(key)) ?? null,
  set: (value: DesktopTalkKey | null) => local.set(key, value)
}
