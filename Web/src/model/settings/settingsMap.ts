/**
 * Settings' pages, the order they come in, and what's on each, for both apps. The pages are grouped by
 * who a change reaches: this device, the gateway in use (every device and every Bot on it), then help. Each setting has one page; other places link to it.
 *
 * The entries are what Search finds. Each names its page and the section it's in, by the section's
 * title, so a result can open the page there. A setting only one app has says which.
 */

import { labsWords } from '@/model/settings/labs'
import { storageWords } from '@/model/storage/GatewayStorage'

export type SettingsPage = 'general' | 'notifications' | 'voice' | 'privacy' | 'labs' | 'gateway' | 'usage' | 'storage' | 'apps' | 'help'

export type SettingsDevice = 'mac' | 'iphone'

export const settingsTitles: Record<SettingsPage, string> = {
  general: 'General',
  notifications: 'Notifications',
  voice: 'Voice',
  privacy: 'Privacy & Security',
  labs: 'Labs',
  gateway: 'Gateway',
  usage: 'Usage',
  storage: 'Storage',
  apps: 'Connect Apps',
  help: 'Help & About'
}

export type SettingsGroup = 'device' | 'gateway' | 'help'

/** The sidebar's (and the iPhone list's) groups, in order. */
export const settingsGroups: ReadonlyArray<{ group: SettingsGroup; pages: readonly SettingsPage[] }> = [
  { group: 'device', pages: ['general', 'notifications', 'voice', 'privacy', 'labs'] },
  { group: 'gateway', pages: ['gateway', 'usage', 'storage', 'apps'] },
  { group: 'help', pages: ['help'] }
]

export const settingsPageIds = settingsGroups.flatMap(({ pages }) => pages)

/** The page an address names. Old addresses land where their settings went; anything else is `null`. */
export function settingsPageOf(tab: string | null | undefined): SettingsPage | null {
  if (tab === 'connection') return 'gateway'
  if (tab === 'plugins') return 'apps'
  return settingsPageIds.includes(tab as SettingsPage) ? (tab as SettingsPage) : null
}

export interface SettingsEntry {
  page: SettingsPage
  /** The title of the section it's in, as the page shows it. */
  section: string
  label: string
  /** Other words someone might look for it by. */
  words?: string
  /** Only in this app. */
  only?: SettingsDevice
}

const entry = (page: SettingsPage, section: string, label: string, more: Partial<Pick<SettingsEntry, 'words' | 'only'>> = {}): SettingsEntry => ({ page, section, label, ...more })

export const settingsEntries: readonly SettingsEntry[] = [
  entry('general', 'Appearance', 'Theme', { words: 'dark light mode' }),
  entry('general', 'Appearance', 'Zoom', { words: 'text size bigger smaller', only: 'mac' }),
  entry('general', 'Chat', 'Send messages with', { words: 'return enter command keyboard', only: 'mac' }),
  entry('general', 'Chat', 'Check spelling while typing', { words: 'spell spellcheck', only: 'mac' }),
  entry('general', 'Your devices', 'Synced settings', { words: 'sync same share devices mac iphone' }),
  entry('general', 'Quick Message', 'Keyboard shortcut', { words: 'option space panel hotkey', only: 'mac' }),
  entry('general', 'This Mac', 'Open at login', { words: 'launch start login items', only: 'mac' }),
  entry('general', 'This Mac', 'Show in menu bar', { words: 'menubar tray icon', only: 'mac' }),
  entry('general', 'Updates', 'Update automatically', { words: 'version restart install', only: 'mac' }),
  entry('notifications', 'Alerts', 'Messages and replies', { words: 'alerts notify' }),
  entry('notifications', 'Alerts', 'When a Bot needs you', { words: 'alerts approve question' }),
  entry('notifications', 'Alerts', 'Finished background tasks', { words: 'alerts done' }),
  entry('notifications', 'Alerts', 'Play a sound', { words: 'sound alert' }),
  entry('notifications', 'Alerts', 'Show previews', { words: 'lock screen hide' }),
  entry('notifications', 'While the App Is Closed', 'Allow notifications', { words: 'push test', only: 'iphone' }),
  entry('notifications', 'Notify me from', 'Gateways that notify you', { words: 'gateway notifications off' }),
  entry('notifications', 'Bots and rooms', 'Mute a Bot or room', { words: 'unmute level silence' }),
  entry('voice', 'Voice and dictation', 'Voice', { words: 'speak tts read aloud' }),
  entry('voice', 'Voice and dictation', 'Speed', { words: 'rate' }),
  entry('voice', 'Voice and dictation', 'Dictation', { words: 'speech to text transcribe stt' }),
  entry('voice', 'Voice calls', 'Call engine', { words: 'call talk' }),
  entry('voice', 'Push to Talk', 'Hold to talk', { words: 'key push talk', only: 'mac' }),
  entry('voice', 'Push to Talk', 'Read Bot replies aloud', { words: 'speak', only: 'mac' }),
  entry('voice', 'On this Mac', 'Microphone', { words: 'input mic', only: 'mac' }),
  entry('voice', 'On this Mac', 'Device voice', { words: 'system voice language', only: 'mac' }),
  entry('voice', 'On This iPhone', 'Device voice', { words: 'system voice language', only: 'iphone' }),
  entry('privacy', 'App Lock', 'Lock', { words: 'touch id face id password' }),
  entry('privacy', 'Network', 'Built-in Tailscale', { words: 'vpn tailnet', only: 'iphone' }),
  entry('labs', labsWords.section, labsWords.statusPlace, { words: 'show what a bot is doing working typing indicator status running background experiment beta' }),
  entry('labs', labsWords.section, labsWords.replyBubbles, { words: 'show replies in bubbles message chat look plain text experiment beta' }),
  entry('labs', labsWords.section, labsWords.clearBox, { words: 'bars goal queue queued background tasks side question notices composer clean clutter experiment beta' }),
  entry('labs', labsWords.section, labsWords.popupLook, { words: 'toast banner alert notification in app message pill card look experiment beta', only: 'mac' }),
  entry('labs', labsWords.section, labsWords.routineCalendar, { words: 'show routines week schedule all day inbox experiment beta', only: 'mac' }),
  entry('labs', labsWords.section, labsWords.shadeReplies, { words: 'reply shading highlight important sentences gray grey fade levels shades strength vercel openrouter key', only: 'mac' }),
  entry('labs', labsWords.section, labsWords.xPosts, { words: 'show twitter links preview tweets' }),
  entry('labs', labsWords.section, labsWords.liveScreen, { words: 'show computer browser live picture watch take over experiment beta' }),
  entry('labs', labsWords.section, labsWords.tinyDictation, { words: 'telegram speech to text on device offline transcribe voice typing experiment beta', only: 'iphone' }),
  entry('gateway', 'Worth doing', 'Update Hermes', { words: 'checkup update plugin config problems' }),
  entry('gateway', 'Gateways', 'Add Gateway', { words: 'switch sign in another' }),
  entry('gateway', 'Connection', 'Name', { words: 'rename gateway' }),
  entry('gateway', 'Connection', 'Address', { words: 'url host status version signed in' }),
  entry('gateway', 'Connection', 'Add your iPhone', { words: 'setup code qr phone', only: 'mac' }),
  entry('gateway', 'Hermes Cloud', 'Cloud machines', { words: 'nous cloud machine' }),
  entry('gateway', 'Sign Out', 'Sign Out', { words: 'log out remove gateway' }),
  entry('usage', 'Where the tokens went', 'Usage', { words: 'tokens cost limit spend' }),
  entry('storage', storageWords.total, 'Total', { words: 'storage disk space free full gateway' }),
  entry('storage', storageWords.byBot, 'Storage by Bot', { words: 'disk space size files chats' }),
  entry('storage', 'On This iPhone', 'Files and pictures', { words: 'cache space clear', only: 'iphone' }),
  entry('general', 'Hidden Bots', 'Hidden Bots', { words: 'hide show bots' }),
  entry('gateway', 'Ask Hermes', 'Ask Hermes', { words: 'main bot set up help', only: 'iphone' }),
  entry('gateway', 'Ask Hermes', 'Bring Over Another Bot', { words: 'import grok openclaw move', only: 'iphone' }),
  entry('apps', 'Plugins', 'Usual Bot plugin', { words: 'plugin install update' }),
  entry('apps', 'Watching a Bot’s browser', 'Picture quality', { words: 'data pixel density' }),
  entry('apps', 'What Bots Can Use', 'Calendar, reminders, contacts and location', { words: 'device access permissions', only: 'iphone' }),
  entry('help', 'About Usual Bot', 'Version', { words: 'about commit build' }),
  entry('help', 'About Usual Bot', 'User Guide', { words: 'help docs' }),
  entry('help', 'About Usual Bot', 'Licenses and Credits', { words: 'licences open source' }),
  entry('help', 'About Usual Bot', 'Report a Problem', { words: 'bug feedback' }),
  entry('help', 'Diagnostics', 'Record diagnostics', { words: 'crash reports slow logs' })
]

const folded = (words: string) => words.toLocaleLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '')

/** What matches every word typed, in this app (`null`: a browser, which has neither app's own): labels first, then the rest. */
export function searchSettings(query: string, device: SettingsDevice | null, entries: readonly SettingsEntry[] = settingsEntries): SettingsEntry[] {
  const words = folded(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const here = entries.filter((item) => !item.only || item.only === device)
  const inLabel = (item: SettingsEntry) => words.every((word) => folded(item.label).includes(word))
  const anywhere = (item: SettingsEntry) => {
    const all = folded([item.label, item.section, settingsTitles[item.page], item.words ?? ''].join(' '))
    return words.every((word) => all.includes(word))
  }
  return [...here.filter(inLabel), ...here.filter((item) => !inLabel(item) && anywhere(item))]
}
