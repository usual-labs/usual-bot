/** Push to talk's key in Usual Bot Desktop, heard in every app: Settings › General chooses it, and the pill names it. */
import { local } from '@/lib/storage'
import { type HoldKeyCode, pushToTalkChoices } from '@/model/voice/pushToTalkKey'
import type { DesktopTalkKey, DesktopTalkStatus, DesktopTrials } from '@shared/desktopTrials'

export const talkKeyChoices: Array<{ value: DesktopTalkKey; label: string; shortLabel: string; code: HoldKeyCode | null }> = [
  { value: 'rightOption', label: 'Right ⌥ Option', shortLabel: 'Right ⌥', code: 'AltRight' },
  { value: 'rightCommand', label: 'Right ⌘ Command', shortLabel: 'Right ⌘', code: 'MetaRight' },
  { value: 'rightControl', label: 'Right ⌃ Control', shortLabel: 'Right ⌃', code: 'ControlRight' },
  // No page hears Fn: the app's helper does, in front and behind.
  { value: 'fn', label: 'Fn (🌐)', shortLabel: 'Fn', code: null }
]

const key = 'desktopTalkKey'

/** The app keeps it too (Desktop/src/settings.ts), for the next launch: this is for the windows to show. */
export const talkKey = {
  get: () => talkKeyChoices.find((choice) => choice.value === local.get(key)) ?? null,
  set: (value: DesktopTalkKey | null) => local.set(key, value)
}

/** One key for both who can hear it: the page while a window of the app is in front, and the app's helper otherwise. */
export function chooseTalkKey(bridge: DesktopTrials, value: DesktopTalkKey | null): Promise<DesktopTalkStatus> {
  talkKey.set(value)
  pushToTalkChoices.choose(talkKeyChoices.find((choice) => choice.value === value)?.code ?? null)
  return bridge.chooseTalkKey(value)
}

/** At launch: a key chosen while only the page heard it, or only the Trials window did, is the key for both. */
export function matchTalkKeys(bridge: DesktopTrials) {
  const chosen = talkKey.get() ?? talkKeyChoices.find((choice) => choice.code !== null && choice.code === pushToTalkChoices.key)
  if (chosen && (talkKey.get() !== chosen || pushToTalkChoices.key !== chosen.code)) void chooseTalkKey(bridge, chosen.value)
}
