/**
 * The `usual-bot` plugin's status in words, and its one button. Install and Update put a message in
 * the main Bot's box (`pluginRequest`), as Needs You does: the app runs no installer here. Afterwards it asks for a restart
 * until Hermes has had one (`pluginRestartOwed`), which the model keeps, so leaving the page doesn't lose it.
 */
import { Button } from '@/components/ui/button'
import { draftForMainBot } from '@/features/askHermes/draftForMainBot'
import { RestartButton } from '@/features/settings/gateway/RestartHermes'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { pluginRequest } from '@/model/checkup/needsYou'
import { restartOwedLine } from '@/model/checkup/restartWords'
import { pluginRestartOwed } from '@/model/checkup/worthDoing'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

export type PluginTone = 'secondary' | 'ink' | 'needsYou' | 'danger'

export interface PluginInstallState {
  /** The status on the right: null while it's being read. */
  status: { text: string; tone: PluginTone } | null
  /** The line under the title. */
  line: { text: string; tone: PluginTone }
  /** The one button, if any. */
  button: 'install' | 'update' | 'restart' | null
  /** What Install or Update asks the main Bot. */
  request: string
  problem: string | null
}

/** `hasOldPlugin`: an older `usual-browser` still serves the browser view, so it's not nothing. */
export function usePluginInstall(gateway: GatewayModel, hasOldPlugin: boolean): PluginInstallState {
  const plugin = useModel(gateway.plugin)
  const { keeping } = plugin
  const updating = keeping?.kind === 'updating'
  const isUpdate = plugin.needsUpdate || hasOldPlugin
  const offersInstall = plugin.phase === 'notInstalled' || plugin.needsUpdate
  const checkup = useModel(gatewayCheckup(gateway))
  const restarting = checkup.isRestarting
  const owed = !updating && pluginRestartOwed(checkup)
  const problem = owed ? checkup.restartProblem : null

  let status: PluginInstallState['status']
  if (updating || restarting || plugin.phase === 'loading') status = null
  else if (owed) status = { text: 'Restart needed', tone: 'needsYou' }
  else if (plugin.phase === 'ready') status = keeping?.kind === 'waiting' ? { text: 'Update waiting', tone: 'secondary' } : plugin.needsUpdate ? { text: 'Update available', tone: 'needsYou' } : { text: plugin.isNewer ? 'Newer than this app' : 'Up to date', tone: 'secondary' }
  else if (plugin.phase === 'notInstalled') status = { text: hasOldPlugin ? 'Older version' : 'Not installed', tone: 'needsYou' }
  else status = { text: 'Couldn’t check', tone: 'danger' }

  let line: PluginInstallState['line']
  if (restarting) line = { text: 'Restarting Hermes…', tone: 'secondary' }
  else if (problem) line = { text: problem, tone: 'danger' }
  else if (owed) line = { text: restartOwedLine(checkup), tone: 'needsYou' }
  else if (updating) line = { text: 'Updating…', tone: 'secondary' }
  else if (keeping?.kind === 'waiting') line = { text: 'Updates by itself when no Bot is working.', tone: 'secondary' }
  else if (keeping?.kind === 'failed' && plugin.needsUpdate) line = { text: `Couldn’t update by itself. ${keeping.message}`, tone: 'danger' }
  else if (plugin.phase === 'failed' && plugin.failure) line = { text: plugin.failure, tone: 'danger' }
  else line = { text: 'Notifications, the browser view and private key cards.', tone: 'secondary' }

  const button: PluginInstallState['button'] = updating || restarting ? null : owed ? (checkup.canRestart ? 'restart' : null) : offersInstall ? (isUpdate ? 'update' : 'install') : null
  return { status, line, button, request: pluginRequest(checkup, plugin.needsUpdate, hasOldPlugin), problem }
}

/** Install or Update, which draft their message for the main Bot, or Restart; nothing when it needs none. */
export function PluginInstallButton({ gateway, state, online }: { gateway: GatewayModel; state: PluginInstallState; online: boolean }) {
  if (!state.button) return null
  if (state.button === 'restart') return <RestartButton checkup={gatewayCheckup(gateway)} />
  return (
    <Button type="button" variant="outline" size="sm" disabled={!online} onClick={() => draftForMainBot(gateway, state.request)}>
      {state.button === 'update' ? 'Update' : 'Install'}
    </Button>
  )
}

export const toneClass: Record<PluginTone, string> = {
  secondary: 'text-secondary-ink',
  ink: 'text-ink',
  needsYou: 'text-needs-you-ink',
  danger: 'text-danger'
}
