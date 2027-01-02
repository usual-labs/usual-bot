/**
 * The settings that can be the same on all your devices, for both apps. What isn't here stays on each: what
 * depends on the device (zoom, widths, the microphone, a voice it has), its notifications, its lock and its sign-ins.
 */
import { labsWords } from '@/model/settings/labs'
import type { SettingsDevice } from '@/model/settings/settingsMap'

export type SyncedId = 'theme' | 'sendKey' | 'exportFormat' | 'speed' | 'language' | 'statusPlace' | 'replyBubbles' | 'clearBox' | 'popupLook' | 'routineCalendar' | 'xPosts' | 'shades'

export interface SyncedSetting {
  /** Its name on the gateway, which must stay. */
  id: SyncedId
  label: string
  /** Where `local` keeps it. They're its parts on the gateway too, so they must stay, and mean the same in both apps. */
  keys: readonly string[]
  /** Only in this app: the other leaves it alone. */
  only?: SettingsDevice
  /** What another value makes wrong here. */
  forgets?: string
  /** What someone should know before it goes. */
  note?: string
}

export const syncedSettings: readonly SyncedSetting[] = [
  { id: 'theme', label: 'Theme', keys: ['appearance'] },
  { id: 'sendKey', label: 'Send messages with', keys: ['commandReturnToSend'], only: 'mac' },
  { id: 'exportFormat', label: 'Export format', keys: ['exportFormat'] },
  { id: 'speed', label: 'Voice speed', keys: ['callSpeed'] },
  // A voice is for one language.
  { id: 'language', label: 'Voice language', keys: ['callLanguage'], forgets: 'callVoice' },
  { id: 'statusPlace', label: labsWords.statusPlace, keys: ['labs.statusPlace'] },
  { id: 'replyBubbles', label: labsWords.replyBubbles, keys: ['labs.replyBubbles'] },
  { id: 'clearBox', label: labsWords.clearBox, keys: ['labs.clearBox'] },
  { id: 'popupLook', label: labsWords.popupLook, keys: ['labs.popupLook'], only: 'mac' },
  { id: 'routineCalendar', label: labsWords.routineCalendar, keys: ['labs.routineCalendar'], only: 'mac' },
  { id: 'xPosts', label: labsWords.xPosts, keys: ['showXPosts'] },
  // iPhone draws two shades whatever the count says, and passes the Mac's on.
  { id: 'shades', label: labsWords.shadeReplies, keys: ['labs.shades', 'labs.shades.service', 'labs.shades.count', 'labs.shades.fade'], note: 'Your API key goes too. It’s kept on your gateway.' }
]

export const syncedWords = {
  title: 'Synced settings',
  section: 'Your devices',
  heading: 'Same on all your devices',
  everywhere: 'All My Devices',
  /** `device`: "this Mac" or "this iPhone". */
  here: (device: string) => `Only ${device[0]!.toUpperCase()}${device.slice(1)}`,
  syncAll: 'Sync All',
  syncNone: 'Sync None',
  none: 'None',
  install: 'Install the Usual Bot plugin to sync.',
  update: 'Update the Usual Bot plugin to sync.',
  connect: 'Connect to your gateway to sync.',
  removeKey: 'Remove this key from all your devices?',
  removeKeyNote: 'None of them can shade replies with it until you add one again.'
} as const
