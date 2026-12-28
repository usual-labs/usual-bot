/**
 * Port of HermesKit/Stores/AppModel+Checkup.swift's `WorthDoing`: something missing on the gateway,
 * with one thing to do about it, for Settings › Gateway, You're In and the sidebar's Needs You.
 *
 * The Mac's "iPhone can't connect" (a loopback gateway) isn't one here: our server dials the
 * gateway, so every browser reaches it however it's bound.
 */
import type { GatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { isOffered } from '@/model/checkup/hermesUpdate'
import { UsualPlugin } from '@/model/plugin'

export type WorthDoing =
  /** One or more Bots lack the Usual Bot plugin, or have it off. With the main Bot among them, the row is about it. */
  | { kind: 'pluginMissing'; profiles: string[] }
  /** The plugin is on in the main Bot, but its settings page answers with an error. */
  | { kind: 'pluginBroken'; profiles: string[] }
  /** The main Bot's copy is older than this build's, the app doesn't see to it by itself, and nothing is missing, broken or owed. Quiet: never counted. */
  | { kind: 'usualPluginUpdate'; version: string }
  /**
   * The plugin was installed or updated and finishes when Hermes restarts, or this page's reports of
   * the chat you're looking at keep failing, so every push goes out as if you were away
   * (`notificationsAway`). A restart is what's offered for both.
   */
  | { kind: 'pluginRestart'; notificationsAway: boolean }
  | { kind: 'hermesUpdate'; version: string | null; current: string | null }
  | { kind: 'configProblems'; count: number }
  | { kind: 'pluginUpdates'; count: number }

const isRunning = (checkup: GatewayCheckup) => checkup.pluginProgress?.kind === 'installing' || checkup.pluginProgress?.kind === 'restarting'
const isBusy = (checkup: GatewayCheckup) => isRunning(checkup) || checkup.pluginProgress?.kind === 'failed'

/** The plugin's update waits for Hermes to restart: the app installed it, the plugin says so, or it refused a report for older code (409). Not while its install runs or just failed. */
export function pluginRestartOwed(checkup: GatewayCheckup): boolean {
  const plugin = checkup.model.plugin
  return (plugin.restartOwed || plugin.reportsRefused) && !isBusy(checkup)
}

/** Bots that lack the plugin or have it off. An older Hermes that can't list them says only whether the main Bot's answers. */
export function pluginMissingProfiles(checkup: GatewayCheckup): string[] {
  if (checkup.isDemo) return checkup.demoPluginMissing
  if (checkup.pluginHealth) return checkup.pluginHealth.missing
  return checkup.model.plugin.phase === 'notInstalled' ? ['default'] : []
}

/** On in the main Bot, but its settings don't answer. A restart owed wins: a just-installed plugin isn't loaded yet. */
export function pluginIsBroken(checkup: GatewayCheckup): boolean {
  if (checkup.isDemo) return checkup.demoPluginBroken
  const plugin = checkup.model.plugin
  if (!checkup.pluginHealth?.mainEnabled || pluginRestartOwed(checkup)) return false
  return plugin.settingsAnsweredServerError || plugin.phase === 'notInstalled'
}

function pluginNeedsUpdate(checkup: GatewayCheckup): boolean {
  if (checkup.isDemo) return checkup.demoPluginUpdate
  const { needsUpdate, keeping } = checkup.model.plugin
  return needsUpdate && (keeping === null || keeping.kind === 'failed') && (checkup.pluginHealth?.mainEnabled ?? true)
}

/** At most one row for the plugin: a restart owed, then broken, then missing, then an update. */
function pluginRow(checkup: GatewayCheckup): WorthDoing | null {
  const away = checkup.model.plugin.reportsFailing
  if (pluginRestartOwed(checkup) || (away && !isBusy(checkup))) return { kind: 'pluginRestart', notificationsAway: away }
  if (pluginIsBroken(checkup)) return { kind: 'pluginBroken', profiles: ['default'] }
  const missing = pluginMissingProfiles(checkup)
  if (missing.length > 0 || checkup.pluginProgress) return { kind: 'pluginMissing', profiles: missing }
  return pluginNeedsUpdate(checkup) ? { kind: 'usualPluginUpdate', version: UsualPlugin.version } : null
}

/** What's missing on the gateway, most useful first. Empty while offline. A row stays while its job runs or just finished, so its outcome shows. */
export function worthDoing(checkup: GatewayCheckup): WorthDoing[] {
  if (!checkup.isOnline) return []
  const rows: WorthDoing[] = []
  const plugin = pluginRow(checkup)
  if (plugin) rows.push(plugin)
  const { update, updateProgress } = checkup
  if (update && (isOffered(update) || updateProgress)) rows.push({ kind: 'hermesUpdate', version: update.sourceVersion, current: update.currentVersion })
  else if (updateProgress) rows.push({ kind: 'hermesUpdate', version: null, current: null })
  if (checkup.config.count > 0) rows.push({ kind: 'configProblems', count: checkup.config.count })
  // Stays while its updates run or just ran, so how they went shows.
  if (checkup.plugins.rows.length > 0) rows.push({ kind: 'pluginUpdates', count: checkup.plugins.rows.length })
  return rows
}

/** The rows that still want something done: not one whose job is running or just ran, and never the plugin's own update. What the marks count. */
export function worthDoingNow(checkup: GatewayCheckup): WorthDoing[] {
  return worthDoing(checkup).filter((row) => {
    switch (row.kind) {
      case 'pluginMissing':
        return row.profiles.length > 0 && !isRunning(checkup)
      case 'pluginBroken':
        return !isRunning(checkup)
      case 'usualPluginUpdate':
        return false
      case 'pluginRestart':
        return !checkup.isRestarting
      case 'hermesUpdate':
        return checkup.update !== null && isOffered(checkup.update) && checkup.updateProgress === null
      case 'configProblems':
        return true
      case 'pluginUpdates':
        return checkup.plugins.rows.some((item) => !checkup.plugins.progress.has(item.id))
    }
  })
}
