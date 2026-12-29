/**
 * The sidebar's "Needs you" list, and the message each row puts in the main Bot's box. A press drafts: the
 * app runs nothing and sends nothing (decisions.md).
 */
import { askHermesMessage } from '@/features/askHermes/askHermes'
import { type BotProfile, botList, PluginRequests, whichPlugin } from '@/features/settings/pluginsWords'
import { askForRestart } from '@/model/checkup/botRestart'
import type { GatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { needsFixing, type PluginUpdateRow } from '@/model/checkup/pluginUpdates'
import { type WorthDoing, worthDoing, worthDoingNow } from '@/model/checkup/worthDoing'
import { UsualPlugin } from '@/model/plugin'

export type NeedsYouItem =
  | WorthDoing
  /** No Bot browses signed in as you (Settings › Plugins' Bot's Browser row says Off). */
  | { kind: 'browser' }

/** Below the separator and uncounted: something to set up, and the Usual Bot plugin's quiet update. */
export const isSetUp = (item: NeedsYouItem) => item.kind === 'browser' || item.kind === 'usualPluginUpdate'

/** One Bot has said it has the plugin, and none browses signed in as you. `hasPlugin` is null until a Bot answers. */
export const browserIsOff = (hasPlugin: Array<boolean | null>, isOn: boolean[]) => hasPlugin.includes(true) && !isOn.includes(true)

/** What's worth doing in its order, so the count is the rows shown, then the quiet plugin update, then what to set up. Empty while offline. */
export function needsYouItems(checkup: GatewayCheckup, browserOff: boolean): NeedsYouItem[] {
  if (!checkup.isOnline) return []
  const update = worthDoing(checkup).filter((row) => row.kind === 'usualPluginUpdate')
  return [...worthDoingNow(checkup), ...update, ...(browserOff ? [{ kind: 'browser' } as const] : [])]
}

/** "A", "A and B", "A, B and C". */
export function andList(items: string[]): string {
  const last = items.at(-1)
  if (last === undefined) return ''
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${last}` : last
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

/** The list's one-line title, and Settings › Gateway's first line. `bot` names a profile. */
export function needsYouTitle(item: NeedsYouItem, bot: (profile: string) => string, pluginUpdates = 0): string {
  switch (item.kind) {
    case 'pluginMissing':
      if (item.profiles.length === 0 || item.profiles.includes('default')) return 'No Usual Bot plugin'
      return item.profiles.length === 1 ? `No plugin in ${bot(item.profiles[0])}` : `No plugin in ${item.profiles.length} Bots`
    case 'pluginBroken':
      return 'Plugin broken'
    case 'usualPluginUpdate':
      return 'Usual Bot plugin'
    case 'pluginRestart':
      return item.notificationsAway ? 'Notifications think you’re away' : 'Restart to finish'
    case 'hermesUpdate':
      return item.version ? `Hermes ${item.version} is out` : 'A Hermes update is out'
    case 'configProblems':
      return plural(item.count, 'config problem')
    case 'pluginUpdates':
      return pluginUpdates > 0 ? plural(pluginUpdates, 'plugin update') : 'A plugin needs a look'
    case 'browser':
      return 'Bot’s Browser is off'
  }
}

/** The row's own line for a screen reader: the title, then the Bots it names. */
export function needsYouSpeech(item: NeedsYouItem, bot: (profile: string) => string, pluginUpdates = 0): string {
  const title = needsYouTitle(item, bot, pluginUpdates)
  const names = item.kind === 'pluginMissing' || item.kind === 'pluginBroken' ? andList(item.profiles.map(bot)) : ''
  return names === '' ? title : `${title}: ${names}`
}

/**
 * What a row's button puts in the main Bot's box. `null` for a restart, which the app does: a Bot
 * can't restart the Hermes it runs on. `hasSecretTool`: the main Bot can take a key in a private card.
 */
export function needsYouMessage(item: NeedsYouItem, checkup: GatewayCheckup, hasSecretTool: boolean): string | null {
  const bot = (profile: string) => checkup.botName(profile)
  switch (item.kind) {
    case 'hermesUpdate':
      return [
        item.version ? `Update Hermes to the newest version, ${item.version}.` : 'Update Hermes to the newest version.',
        'Before you restart it, tell me what will stop and for how long, and wait for my OK.',
        'After the restart, check which version is running and tell me.'
      ].join(' ')
    case 'pluginMissing':
      return `${pluginMissingMessage(item.profiles, bot)} ${linkedCopies} ${whichPlugin} ${askForRestart}`
    case 'pluginBroken':
      return `The Usual Bot plugin is installed on the main Bot (Hermes profile \`default\`) but doesn’t work: its settings page answers with an error. Find out why and fix it. ${whichPlugin} ${replacing} ${askForRestart}`
    case 'usualPluginUpdate': {
      const { keeping } = checkup.model.plugin
      const said = keeping?.kind === 'failed' ? ` Usual Bot tried it by itself, and Hermes said: ${keeping.message.trim().replace(/\.+$/, '')}.` : ''
      return `Update the Usual Bot plugin on the main Bot (Hermes profile \`default\`), which the other Bots share.${said} ${whichPlugin} ${replacing} ${askForRestart}`
    }
    case 'pluginUpdates':
      return pluginUpdatesMessage(checkup.plugins.rows, bot)
    case 'configProblems':
      return `Hermes ignores parts of the config of ${botList(checkup.config.bots.map(({ profile }) => ({ name: bot(profile), profile })))}. List each problem and how you’d fix it, and wait for my OK before you change anything.`
    case 'pluginRestart':
      return null
    case 'browser': {
      const mainBot: BotProfile = { name: bot('default'), profile: 'default' }
      return askHermesMessage(PluginRequests.browser([mainBot], []), hasSecretTool)
    }
  }
}

/**
 * What Settings › Plugins and Ask Hermes ask the main Bot: Needs You's own words. `replacesOld`: a Bot still
 * has one of the two plugins from before they became one.
 */
export function pluginRequest(checkup: GatewayCheckup, isUpdate: boolean, replacesOld = false): string {
  const message = needsYouMessage(isUpdate ? { kind: 'usualPluginUpdate', version: UsualPlugin.version } : { kind: 'pluginMissing', profiles: ['default'] }, checkup, false)
  return `${message}${replacesOld ? ' It replaces the older plugins `usual-push` and `usual-browser`: remove those from every Bot that has them.' : ''}`
}

/** What a Bot can't guess, and would make a copy for: an update then changes the one copy (`usualPluginInstall.ts`). */
const linkedCopies = 'Every other Bot gets a link to the main Bot’s copy in its own plugins folder, not a copy of its own. Turn it on in each, and check that it loaded.'

/**
 * For a plugin that's there already: Hermes replaces it only with `--force`, which also accepts what its scan
 * finds, so a Bot stops and asks. Hermes scans first, so "already exists" means the scan passed.
 */
const replacing =
  'Install it without `--force` first, so Hermes’s security scan decides. If Hermes then only says the plugin already exists, the scan passed: run it again with `--force`, which replaces the old copy. If the scan stops it, don’t force it, and tell me what it found.'

function pluginMissingMessage(profiles: string[], bot: (profile: string) => string): string {
  const install = 'Install the Usual Bot plugin on the main Bot (Hermes profile `default`), which the other Bots share'
  if (profiles.includes('default')) return `${install}.`
  return `${install}, and on ${botList(profiles.map((profile) => ({ name: bot(profile), profile })))}, ${profiles.length === 1 ? 'which doesn’t have it' : 'which don’t have it'}.`
}

/** Each plugin with an update, by Bot, and any Hermes won't update until it's fixed, with its reason. */
export function pluginUpdatesMessage(rows: PluginUpdateRow[], bot: (profile: string) => string): string {
  const updates = rows.filter((row) => !needsFixing(row))
  const parts = updates.length > 0 ? [`Update these plugins: ${andList(updates.map((row) => `${row.check.name} in ${bot(row.profile)}`))}.`] : []
  for (const row of rows.filter(needsFixing)) {
    const reason = (row.check.needsFixing ?? '').trim().replace(/\.+$/, '')
    parts.push(`Hermes won’t update ${row.check.name} in ${bot(row.profile)} until it’s fixed: ${reason}. Fix it first.`)
  }
  return [...parts, askForRestart].join(' ')
}
