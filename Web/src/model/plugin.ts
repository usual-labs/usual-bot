/**
 * Port of HermesKit/Push/UsualPlugin.swift and the plugin-reading half of Push/PushSettings.swift
 * (`refresh`, `settings(on:)`, `pluginVersion`, `needsUpdate`, `tagsGateway`).
 *
 * The `usual-bot` plugin (`Integrations/usual-bot`): push, a Bot's browser, and telling a Bot in the
 * app's chats that it's talking through Usual Bot. Before 0.6.0 it was two plugins, `usual-push`
 * and `usual-browser`, and a gateway that hasn't updated still answers under their names. This
 * reads which one the gateway runs; registering this browser for notifications builds on it.
 */
import type { GatewayHTTP } from '@/gateway/http'
import { GatewayHTTPFailure } from '@/gateway/http'
import { describeError } from '@/gateway/errors'
import type { RPC } from '@/gateway/rpc'
import { Observable } from '@/model/observable'

export const UsualPlugin = {
  name: 'usual-bot',
  /** The version this build was made with (the Apple apps' `UsualPlugin.version`). An older one is offered as an update. */
  version: '0.23.0',
  path: '/api/plugins/usual-bot',
  oldPushPath: '/api/plugins/usual-push',
  oldBrowserPath: '/api/plugins/usual-browser',
  replaced: ['usual-push', 'usual-browser'],
  /**
   * What `plugins.manage` installs: this repository's folder, from its default branch. Hermes pins
   * `ref` only to a full commit, and a build doesn't know its own.
   */
  source: 'usual-labs/usual-bot#Integrations/usual-bot'
} as const

/** Whether `installed` is older than this build's plugin. A plugin that doesn't say is. */
export function isOlderPlugin(installed: string | null | undefined, mine: string = UsualPlugin.version): boolean {
  if (!installed) return true
  const parts = (version: string) => version.split('.').map((part) => Number.parseInt(part, 10) || 0)
  const ours = parts(mine)
  const theirs = parts(installed)
  for (let index = 0; index < Math.max(ours.length, theirs.length); index++) {
    const a = theirs[index] ?? 0
    const b = ours[index] ?? 0
    if (a !== b) return a < b
  }
  return false
}

/** How the install went in one profile, for Settings › Plugins to say per Bot. */
export type ProfileInstall = { profile: string; ok: true; restart: boolean } | { profile: string; ok: false; problem: string }

/**
 * Installs the plugin into each profile, or replaces the copy there, and then takes out the two it
 * replaces. `force` is the user's yes to Hermes's install scan, which calls this plugin "caution"
 * for reading Chrome's version and naming sudo prompts. Stops at the first profile that fails; the
 * ones before it keep theirs. True when the gateway has to restart before the plugin runs.
 */
export async function installPlugin(rpc: RPC, profiles: string[], onProfile?: (result: ProfileInstall) => void): Promise<boolean> {
  let restart = false
  for (const profile of profiles) {
    let result: { restart_required?: boolean }
    try {
      result = await rpc.request<{ restart_required?: boolean }>(
        'plugins.manage',
        { action: 'install', identifier: UsualPlugin.source, force: true, enable: true, profile },
        180_000
      )
    } catch (error) {
      onProfile?.({ profile, ok: false, problem: describeError(error) })
      throw error
    }
    onProfile?.({ profile, ok: true, restart: result?.restart_required === true })
    restart = restart || result?.restart_required === true
    for (const old of UsualPlugin.replaced) {
      // Most profiles never had one or the other: "not found" is fine.
      await rpc.request('plugins.manage', { action: 'remove', name: old, profile }).catch(() => undefined)
    }
  }
  return restart
}

/** Tells the plugin the app opened this chat, so its Bot hears it's talking through Usual Bot. An older plugin has no such route. */
export async function noteChat(http: GatewayHTTP, sessionId: string): Promise<void> {
  await http(`${UsualPlugin.path}/chats/${encodeURIComponent(sessionId)}`, { method: 'PUT' }).catch(() => undefined)
}

export type PluginPhase = 'loading' | 'ready' | 'notInstalled' | 'failed'

/** What `GET …/settings` answers: the devices it pushes to, its version from 0.5.0, and each chat's notification rules from 0.17.0 (`alertRules.ts`). */
export interface PluginSettings {
  devices: Array<Record<string, unknown>>
  version?: string
  alerts?: unknown
}

/** Which plugin the gateway runs, read from its settings route. */
export class PluginStatus extends Observable {
  phase: PluginPhase = 'loading'
  failure: string | null = null
  /** The plugin's version, when it says (`PushSettings.pluginVersion`). It's also `usual-push`'s from before the plugins merged. */
  pluginVersion: string | null = null
  /** The plugin seals which gateway sent each notification (0.5.0 and later, which say their version). */
  tagsGateway = false
  /** Where the plugin answers: `usual-bot`'s routes, or `usual-push`'s on a gateway with the plugins from before they merged. */
  path: string = UsualPlugin.path
  /** The settings as last read, for the notifications to build on. */
  settings: PluginSettings | null = null

  /** The gateway has the plugin, but older than this build's: from before the merge, or before a change since. */
  get needsUpdate(): boolean {
    return this.phase === 'ready' && isOlderPlugin(this.pluginVersion)
  }

  get isInstalled(): boolean {
    return this.phase === 'ready'
  }

  /** Asks the gateway again which plugin it has. */
  async refresh(http: GatewayHTTP) {
    try {
      const settings = await this.read(http)
      this.settings = settings
      this.pluginVersion = typeof settings.version === 'string' ? settings.version : null
      this.tagsGateway = this.pluginVersion !== null
      this.phase = 'ready'
      this.failure = null
    } catch (error) {
      if (error instanceof GatewayHTTPFailure && error.status === 404) {
        this.phase = 'notInstalled'
        this.failure = null
      } else {
        this.phase = 'failed'
        this.failure = describeError(error)
      }
      this.settings = null
    }
    this.changed()
  }

  private async read(http: GatewayHTTP): Promise<PluginSettings> {
    try {
      const settings = await http<PluginSettings>(`${UsualPlugin.path}/settings`)
      this.path = UsualPlugin.path
      return { devices: Array.isArray(settings?.devices) ? settings.devices : [], version: settings?.version, alerts: settings?.alerts }
    } catch (error) {
      if (!(error instanceof GatewayHTTPFailure) || error.status !== 404) throw error
      const settings = await http<PluginSettings>(`${UsualPlugin.oldPushPath}/settings`)
      this.path = UsualPlugin.oldPushPath
      return { devices: Array.isArray(settings?.devices) ? settings.devices : [], version: settings?.version, alerts: settings?.alerts }
    }
  }

  /** The demo: as if the gateway had this build's plugin (`?demo-plugin-update` for an older one). */
  showDemo(older = false) {
    this.phase = 'ready'
    this.tagsGateway = true
    this.pluginVersion = older ? '0.1.0' : UsualPlugin.version
    this.changed()
  }

  clear() {
    this.phase = 'loading'
    this.pluginVersion = null
    this.tagsGateway = false
    this.path = UsualPlugin.path
    this.settings = null
    this.changed()
  }
}
