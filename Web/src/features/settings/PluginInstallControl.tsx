/**
 * Port of UsualUI/Settings/PluginsSettings.swift's `PluginRow` state and its Install or Update
 * button: the `usual-bot` plugin's status in words, and Hermes's own installer (`pluginInstaller`,
 * which the Gateway page shares) after you say yes to its "caution" rating. When the installer
 * fails, Ask Hermes hands the job to the main Bot (`PluginRequests.installPlugin`). Afterwards it asks
 * for a restart until Hermes has had one (`pluginRestartOwed`), which the model keeps, so leaving the
 * page doesn't lose it.
 */
import { useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { askHermes } from '@/features/askHermes/askHermes'
import { RestartButton } from '@/features/settings/gateway/RestartHermes'
import { pluginInstaller } from '@/features/settings/pluginInstall'
import { installPluginWords, PluginRequests } from '@/features/settings/pluginsWords'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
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
  button: 'install' | 'update' | 'askHermes' | 'restart' | null
  problem: string | null
}

/** `hasOldPlugin`: an older `usual-browser` still serves the browser view, so it's not nothing. */
export function usePluginInstall(gateway: GatewayModel, hasOldPlugin: boolean): PluginInstallState {
  const plugin = useModel(gateway.plugin)
  const installer = useModel(pluginInstaller(gateway))
  const { keeping } = plugin
  const installing = installer.phase === 'installing' || keeping?.kind === 'updating'
  const isUpdate = plugin.needsUpdate || hasOldPlugin
  const offersInstall = plugin.phase === 'notInstalled' || plugin.needsUpdate
  // Hermes's installer refused, in its words.
  const problem = installer.phase === 'failed' ? (installer.problem ?? 'Hermes’s installer stopped.') : null
  const checkup = useModel(gatewayCheckup(gateway))
  const restarting = checkup.isRestarting
  const owed = !installing && pluginRestartOwed(checkup)
  const restartProblem = owed ? checkup.restartProblem : null

  let status: PluginInstallState['status']
  if (installing || restarting || plugin.phase === 'loading') status = null
  else if (owed) status = { text: 'Restart needed', tone: 'needsYou' }
  else if (plugin.phase === 'ready') status = keeping?.kind === 'waiting' ? { text: 'Update waiting', tone: 'secondary' } : plugin.needsUpdate ? { text: 'Update available', tone: 'needsYou' } : { text: plugin.isNewer ? 'Newer than this app' : 'Up to date', tone: 'secondary' }
  else if (plugin.phase === 'notInstalled') status = { text: hasOldPlugin ? 'Older version' : 'Not installed', tone: 'needsYou' }
  else status = { text: 'Couldn’t check', tone: 'danger' }

  let line: PluginInstallState['line']
  if (problem) line = { text: problem, tone: 'danger' }
  else if (restarting) line = { text: 'Restarting Hermes…', tone: 'secondary' }
  else if (restartProblem) line = { text: restartProblem, tone: 'danger' }
  else if (owed) line = { text: restartOwedLine(checkup), tone: 'needsYou' }
  else if (installing) line = { text: isUpdate ? 'Updating…' : 'Installing…', tone: 'secondary' }
  else if (keeping?.kind === 'waiting') line = { text: 'Updates by itself when no Bot is working.', tone: 'secondary' }
  else if (keeping?.kind === 'failed' && plugin.needsUpdate) line = { text: `Couldn’t update by itself. ${keeping.message}`, tone: 'danger' }
  else if (plugin.phase === 'failed' && plugin.failure) line = { text: plugin.failure, tone: 'danger' }
  else line = { text: 'Notifications, the browser view and private key cards.', tone: 'secondary' }

  const button: PluginInstallState['button'] = installing || restarting ? null : problem ? 'askHermes' : owed ? (checkup.canRestart ? 'restart' : null) : offersInstall ? (isUpdate ? 'update' : 'install') : null
  return { status, line, button, problem: problem ?? restartProblem }
}

/** Install, Update or Ask Hermes, whichever the plugin needs; nothing when it needs none. */
export function PluginInstallButton({ gateway, state, online }: { gateway: GatewayModel; state: PluginInstallState; online: boolean }) {
  const [confirming, setConfirming] = useState(false)
  if (!state.button) return null
  if (state.button === 'restart') return <RestartButton checkup={gatewayCheckup(gateway)} />
  if (state.button === 'askHermes') {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => askHermes({ message: PluginRequests.installPlugin(state.problem) })}>
        Ask Hermes
      </Button>
    )
  }
  const verb = state.button === 'update' ? 'Update' : 'Install'
  return (
    <>
      <Button type="button" variant="outline" size="sm" disabled={!online} onClick={() => setConfirming(true)}>
        {verb}
      </Button>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent className="bg-floating shadow-float">
          <AlertDialogHeader>
            <AlertDialogTitle>{verb === 'Update' ? 'Update the Usual Bot plugin?' : 'Install the Usual Bot plugin?'}</AlertDialogTitle>
            <AlertDialogDescription>{installPluginWords}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void pluginInstaller(gateway).install()}>{verb}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

export const toneClass: Record<PluginTone, string> = {
  secondary: 'text-secondary-ink',
  ink: 'text-ink',
  needsYou: 'text-needs-you-ink',
  danger: 'text-danger'
}
