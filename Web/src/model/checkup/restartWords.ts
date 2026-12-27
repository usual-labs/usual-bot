/**
 * Port of UsualUI/Settings/RestartWords.swift: what each Restart for the plugin's install or update
 * says, wherever it's offered: Settings › Plugins and Gateway, and the sidebar's Needs You.
 */
import type { GatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { pluginRestartOwed } from '@/model/checkup/worthDoing'

export interface OwedRestart {
  /** Reports fail, so notifications think you're away. */
  away: boolean
  /** An update waits for the restart. Without one, failing reports are only said to fail, since nothing says why. */
  updateWaits: boolean
  fresh: boolean
  /** The Bots each got their own copy, which you'd otherwise take for one shared copy. */
  copies?: boolean
  /** False for a Hermes with no restart route. */
  canRestart: boolean
}

export function restartOwedWords({ away, updateWaits, fresh, copies = false, canRestart }: OwedRestart): string {
  const where = canRestart ? '' : ' where it runs'
  if (away && updateWaits) return `Notifications think you’re away. Restart Hermes${where} to finish the plugin update.`
  // No button where Hermes can't be restarted from here, so one sentence fits both.
  if (away) return 'Notifications think you’re away: the plugin keeps failing. Restarting Hermes may fix it.'
  const done = `${fresh ? 'Installed' : 'Updated'}. Restart Hermes${where} to finish.`
  return copies ? `${done} Each Bot has its own copy, not a link to the main Bot’s.` : done
}

/** What's left after the plugin went in on this gateway. */
export function restartOwedLine(checkup: GatewayCheckup): string {
  const plugin = checkup.model.plugin
  return restartOwedWords({ away: plugin.reportsFailing, updateWaits: pluginRestartOwed(checkup), fresh: plugin.installedFresh, copies: plugin.installedCopies, canRestart: checkup.canRestart })
}

/** The confirm's message: the app's restart doesn't wait for running replies. `running` is how many Hermes says are; `null` when it doesn't. */
export function restartConfirmWords(running: number | null): string {
  const pause = 'Bots stop answering for a moment while Hermes restarts.'
  if (running === null) return 'Replies still running stop, and Bots stop answering for a moment while Hermes restarts.'
  if (running === 0) return pause
  return `This stops ${running} ${running === 1 ? 'reply' : 'replies'} still running. ${pause}`
}
