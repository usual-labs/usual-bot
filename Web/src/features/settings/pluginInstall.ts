/**
 * Port of HermesKit/Stores/AppModel+Plugin.swift's `installPlugin`: installs the `usual-bot`
 * plugin into every Bot, hidden ones included, or updates it there, with Hermes's own installer
 * (`plugins.manage`), then asks the gateway again what it has. Keeps how each profile went, so
 * Settings › Plugins can say it per Bot, and keeps it while the gateway is in use.
 */
import { describeError, errorWords } from '@/gateway/errors'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { installPlugin, type ProfileInstall } from '@/model/plugin'

export type InstallPhase = 'idle' | 'installing' | 'finished' | 'failed'

export class PluginInstaller extends Observable {
  phase: InstallPhase = 'idle'
  /** Every profile it's going through, in order. */
  profiles: string[] = []
  results: ProfileInstall[] = []
  /** The gateway has to restart before the plugin runs: Hermes says so when no running gateway took it. */
  needsRestart = false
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
    this.needsRestart = false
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
      } else {
        const link = model.onlineLink
        if (!link) throw new Error(errorWords.notConnected)
        const list = await link.request<{ profiles?: Array<{ name?: unknown }> }>('profiles.list', { include_sessions: false })
        if (!Array.isArray(list?.profiles)) throw new Error(errorWords.invalidResponse)
        this.profiles = list.profiles.flatMap((row) => (typeof row.name === 'string' ? [row.name] : []))
        this.changed()
        this.needsRestart = await installPlugin(link, this.profiles, (result) => {
          this.results = [...this.results, result]
          this.changed()
        })
        if (model.http) await model.plugin.refresh(model.http)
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
