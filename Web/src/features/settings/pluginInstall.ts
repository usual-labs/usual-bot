/**
 * Port of HermesKit/Stores/AppModel+Plugin.swift's `installPlugin`: installs the `usual-bot`
 * plugin into every Bot, hidden ones included, or updates it there, with Hermes's own installer
 * (`plugins.manage`, `usualPluginInstall.ts`), then asks the gateway again what it has. Keeps how each profile went, so
 * Settings › Plugins can say it per Bot, and keeps it while the gateway is in use.
 */
import { describeError, errorWords } from '@/gateway/errors'
import { allProfiles, installUsualPlugin } from '@/model/checkup/usualPluginInstall'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import type { ProfileInstall } from '@/model/plugin'

export type InstallPhase = 'idle' | 'installing' | 'finished' | 'failed'

export class PluginInstaller extends Observable {
  phase: InstallPhase = 'idle'
  /** Every profile it's going through, in order. */
  profiles: string[] = []
  results: ProfileInstall[] = []
  problem: string | null = null

  constructor(private readonly model: GatewayModel) {
    super()
  }

  /** How a profile went: done, failed, or not tried (after the first that failed, as the Mac stops there). */
  resultFor(profile: string): ProfileInstall | null {
    return this.results.find((result) => result.profile === profile) ?? null
  }

  async install() {
    if (this.phase === 'installing') return
    const model = this.model
    this.phase = 'installing'
    this.results = []
    this.problem = null
    this.changed()
    try {
      if (model.isDemo) {
        this.profiles = [...model.contacts, ...model.hiddenBots].filter((contact) => contact.kind === 'agent').map((contact) => contact.details?.profile ?? contact.id)
        this.changed()
        for (const profile of this.profiles) {
          await new Promise((resolve) => setTimeout(resolve, 350))
          this.results = [...this.results, { profile, ok: true, restart: false }]
          this.changed()
        }
        model.plugin.showDemo(false)
        model.plugin.installed(false)
      } else {
        if (!model.onlineLink) throw new Error(errorWords.notConnected)
        this.profiles = await allProfiles(model.onlineLink)
        this.changed()
        // Whatever Hermes says about restarting, the row then asks for one (`PluginStatus.restartOwed`).
        await installUsualPlugin(model, (result) => {
          this.results = [...this.results, result]
          this.changed()
        })
      }
      this.phase = 'finished'
    } catch (error) {
      this.problem = describeError(error)
      this.phase = 'failed'
    }
    this.changed()
  }
}

const installers = new WeakMap<GatewayModel, PluginInstaller>()

export function pluginInstaller(model: GatewayModel): PluginInstaller {
  let installer = installers.get(model)
  if (!installer) {
    installer = new PluginInstaller(model)
    installers.set(model, installer)
  }
  return installer
}
