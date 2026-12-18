/**
 * Port of UsualUI/Settings/PluginsSettings.swift's `PluginRow` state and its Install or Update
 * button: the `usual-bot` plugin's status in words, and Hermes's own installer (`pluginInstaller`,
 * which the Gateway page shares) after you say yes to its "caution" rating. When the installer
 * fails, Ask Hermes hands the job to the main Bot (`PluginRequests.installPlugin`).
 *
 * Restarting Hermes from here is the Gateway checkup's; until it's on the web, a plugin that needs
 * a restart says so and offers no button.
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
import { pluginInstaller } from '@/features/settings/pluginInstall'
import { PluginRequests } from '@/features/settings/pluginsWords'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

export type PluginTone = 'secondary' | 'ink' | 'needsYou' | 'danger'

export interface PluginInstallState {
  /** The status on the right: null while it's being read. */
  status: { text: string; tone: PluginTone } | null
  /** The line under the title. */
  line: { text: string; tone: PluginTone }
  /** The one button, if any. */
  button: 'install' | 'update' | 'askHermes' | null
  problem: string | null
}

export function usePluginInstall(gateway: GatewayModel): PluginInstallState {
  const plugin = useModel(gateway.plugin)
  const installer = useModel(pluginInstaller(gateway))
  const installing = installer.phase === 'installing'
  const isUpdate = plugin.needsUpdate
  const offersInstall = plugin.phase === 'notInstalled' || plugin.needsUpdate
  // Hermes's installer refused, in its words.
  const problem = installer.phase === 'failed' ? (installer.problem ?? 'Hermes’s installer stopped.') : null

  let status: PluginInstallState['status']
  if (installing || plugin.phase === 'loading') status = null
  else if (plugin.phase === 'ready') status = plugin.needsUpdate ? { text: 'Update available', tone: 'needsYou' } : { text: 'Installed', tone: 'secondary' }
  else if (plugin.phase === 'notInstalled') status = { text: 'Not installed', tone: 'needsYou' }
  else status = { text: 'Couldn’t check', tone: 'danger' }

  let line: PluginInstallState['line']
  if (problem) line = { text: problem, tone: 'danger' }
  else if (installer.needsRestart) line = { text: 'Restart Hermes to finish.', tone: 'needsYou' }
  else if (installing) line = { text: isUpdate ? 'Updating…' : 'Installing…', tone: 'secondary' }
  else if (plugin.phase === 'failed' && plugin.failure) line = { text: plugin.failure, tone: 'danger' }
  else if (plugin.phase === 'ready') line = { text: 'Notifications, the browser view and private key cards. One copy, linked into every Bot, including new ones.', tone: 'secondary' }
  else line = { text: 'Notifications, the browser view and private key cards.', tone: 'secondary' }

  const button: PluginInstallState['button'] = installing ? null : problem ? 'askHermes' : installer.needsRestart ? null : offersInstall ? (isUpdate ? 'update' : 'install') : null
  return { status, line, button, problem }
}

/** Install, Update or Ask Hermes, whichever the plugin needs; nothing when it needs none. */
export function PluginInstallButton({ gateway, state, online }: { gateway: GatewayModel; state: PluginInstallState; online: boolean }) {
  const [confirming, setConfirming] = useState(false)
  if (!state.button) return null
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
            {/* The same sentence as the Gateway page's row: installing accepts Hermes's "caution" rating. */}
            <AlertDialogDescription>Hermes adds it to every Bot from GitHub, accepting its “caution” rating, and may restart.</AlertDialogDescription>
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

/** The plugin as one row of its own, for Ask Hermes's sheet when keys can't go in a private card. */
export function PluginInstallRow({ gateway }: { gateway: GatewayModel }) {
  const state = usePluginInstall(gateway)
  const online = gateway.isDemo || gateway.linkState.kind === 'online'
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2.5 text-[13px]">
      <span className="min-w-0 flex-1">
        <span className="text-ink">Usual Bot plugin</span>
        {state.status && <span className={`ml-2 ${toneClass[state.status.tone]}`}>{state.status.text}</span>}
      </span>
      <PluginInstallButton gateway={gateway} state={state} online={online} />
    </div>
  )
}
