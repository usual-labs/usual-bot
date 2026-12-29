/** Light, dark or as iOS has it: the app's own choice, kept on this phone and held from its start. */
import { Appearance } from 'react-native'
import { local } from '@/lib/storage'
import { native } from '../../modules/app-lock'

export type Look = 'system' | 'light' | 'dark'

const key = 'appearance'

export function appearance(): Look {
  const kept = local.get(key)
  return kept === 'light' || kept === 'dark' ? kept : 'system'
}

export function setAppearance(look: Look) {
  local.set(key, look === 'system' ? null : look)
  hold()
}

function hold() {
  const look = appearance()
  Appearance.setColorScheme(look === 'system' ? 'unspecified' : look)
  // The lock's own screen is Swift's.
  void native?.setAppearance?.(look)
}

if (appearance() !== 'system') hold()
