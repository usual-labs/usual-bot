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
import { Observable } from '@/model/observable'

export const UsualPlugin = {
  name: 'usual-bot',
  /** The plugin this build was made with (`scripts/release-numbers.mjs`): an older one on the gateway is updated to it. Unknown reads as one nothing is older than. */
  version: typeof __PLUGIN_VERSION__ === 'string' ? __PLUGIN_VERSION__ : '0.0.0',
  /** Its commit, which is what Hermes installs. `null` in a build that isn't a release: Hermes then takes the newest on GitHub. */
  ref: (typeof __PLUGIN_REF__ === 'string' && __PLUGIN_REF__) || null,
  path: '/api/plugins/usual-bot',
  oldPushPath: '/api/plugins/usual-push',
  oldBrowserPath: '/api/plugins/usual-browser',
  replaced: ['usual-push', 'usual-browser'],
  /** What `plugins.manage` installs: this repository's folder, at `ref` or on its default branch. */
  source: 'usual-labs/usual-bot#Integrations/usual-bot'
}

/** Whether `installed` is older than `mine`, this build's plugin unless said. A plugin that doesn't say is. */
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

/** Tells the plugin the app opened this chat, so its Bot hears it's talking through Usual Bot. An older plugin has no such route. */
export async function noteChat(http: GatewayHTTP, sessionId: string): Promise<void> {
  await http(`${UsualPlugin.path}/chats/${encodeURIComponent(sessionId)}`, { method: 'PUT' }).catch(() => undefined)
}

/**
 * What the app does about an older plugin by itself (`keepPlugin.ts`): waits for Hermes to have
 * nothing running, replaces it and restarts Hermes, and says when it's done. `failed` once a try
 * didn't work, which leaves the Update button.
 */
export type Keeping = { kind: 'waiting' } | { kind: 'updating' } | { kind: 'done' } | { kind: 'failed'; message: string }

export type PluginPhase = 'loading' | 'ready' | 'notInstalled' | 'failed'

/** What `GET …/settings` answers: the devices it pushes to, its version from 0.5.0, and each chat's notification rules from 0.17.0 (`alertRules.ts`). */
export interface PluginSettings {
  devices: Array<Record<string, unknown>>
  version?: string
  alerts?: unknown
  /** The plugin's code changed under the running Hermes (0.22.0 and later). */
  restart_owed?: unknown
  /** Which Hermes process answered, by the plugin's token for it (0.22.0 and later). */
  process?: unknown
}

/** Reports go every few seconds while you use the app, so three in a row is a few seconds' worth. */
const failuresToSay = 3

const withDevices = (settings: PluginSettings): PluginSettings => ({ ...settings, devices: Array.isArray(settings?.devices) ? settings.devices : [] })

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
  /** The last read answered HTTP 5xx: the only sign that a plugin that's on doesn't run. */
  settingsAnsweredServerError = false
  /** The plugin says it finishes updating when Hermes restarts. */
  private saysRestart = false
  /** The Hermes process that answered last, while it says. */
  private process: string | null = null
  /** The app installed or updated the plugin under this process (`null` inside when the plugin didn't say one). */
  private installedUnder: { process: string | null } | null = null
  /** That was an install, not an update. */
  installedFresh = false
  /** That install couldn't link the other Bots to the main Bot's copy, so each got its own. */
  installedCopies = false
  /** This page's reports of the chat you're looking at fail on the plugin, so notifications think you're away. Cleared by the next that goes through. */
  reportsFailing = false
  /** The plugin refused the last report for code older than its routes (409): an update this Hermes hasn't run. */
  reportsRefused = false
  /** `null` when there's nothing it does, or may do, by itself. */
  keeping: Keeping | null = null
  private failedReports = 0

  // MARK: - Restarts (PushSettings+Restart.swift)
  //
  // Hermes 1.0.3 and later load an updated plugin into the running gateway and answer
  // `restart_required: false`, but once that left the plugin's routes calling code the process
  // didn't have, and every presence report failed until a restart. So an install or update from the
  // app is owed a restart until Hermes has had one.

  /** What installing or updating the plugin waits for: Hermes restarting. */
  get restartOwed(): boolean {
    return this.saysRestart || this.installedUnder !== null
  }

  /** The process the plugin last named, while it answers. */
  get processNow(): string | null {
    return this.phase === 'ready' ? this.process : null
  }

  /** The app has just installed (`fresh`) or updated the plugin, and read it again. `copies`: the other Bots each got their own copy. */
  installed(fresh: boolean, copies = false) {
    this.installedUnder = { process: this.process }
    this.installedFresh = fresh
    this.installedCopies = copies
    this.changed()
  }

  /**
   * After the app asked Hermes to restart and read the settings again: whether it restarted. A plugin
   * that names its process restarted when another process answers; an older one only when the gateway
   * went quiet and came back. A separate `hermes dashboard` serves the plugin's routes on Hermes Cloud
   * and in the Docker image, and isn't restarted with the gateway.
   */
  restartSeen(before: string | null, wentQuiet: boolean): boolean {
    const after = this.processNow
    const seen = after === null ? before === null && wentQuiet : after !== before
    if (seen) {
      this.installedUnder = null
      this.saysRestart = false
      this.changed()
    }
    return seen
  }

  /** What the settings said about the process. Another process than the install's is a restart. */
  private heard(settings: PluginSettings) {
    this.saysRestart = settings.restart_owed === true
    this.process = typeof settings.process === 'string' ? settings.process : null
    if (this.installedUnder && this.process !== null && this.process !== this.installedUnder.process) this.installedUnder = null
  }

  /**
   * A presence report went through (`null`) or failed with this HTTP status. A 409 is the plugin
   * saying its routes met older code; a run of 5xx says much the same. Being offline isn't a status.
   */
  reported(status: number | null) {
    const before = `${this.reportsFailing}${this.reportsRefused}`
    if (status === null) {
      this.failedReports = 0
      this.reportsFailing = false
      this.reportsRefused = false
    } else if (status === 409) {
      this.reportsFailing = true
      this.reportsRefused = true
    } else if (status >= 500 && ++this.failedReports >= failuresToSay) {
      this.reportsFailing = true
    }
    if (`${this.reportsFailing}${this.reportsRefused}` !== before) this.changed()
  }

  /** The gateway has the plugin, but older than this build's: from before the merge, or before a change since. */
  get needsUpdate(): boolean {
    return this.phase === 'ready' && isOlderPlugin(this.pluginVersion)
  }

  /** The gateway's plugin came with a newer app than this one, on another device: it's left as it is. */
  get isNewer(): boolean {
    return this.phase === 'ready' && this.pluginVersion !== null && isOlderPlugin(UsualPlugin.version, this.pluginVersion)
  }

  keep(keeping: Keeping | null) {
    if (this.keeping === null && keeping === null) return
    this.keeping = keeping
    this.changed()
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
      this.heard(settings)
      this.settingsAnsweredServerError = false
      this.phase = 'ready'
      this.failure = null
    } catch (error) {
      this.settingsAnsweredServerError = error instanceof GatewayHTTPFailure && error.status >= 500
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
      return withDevices(settings)
    } catch (error) {
      if (!(error instanceof GatewayHTTPFailure) || error.status !== 404) throw error
      const settings = await http<PluginSettings>(`${UsualPlugin.oldPushPath}/settings`)
      this.path = UsualPlugin.oldPushPath
      return withDevices(settings)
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
    this.settingsAnsweredServerError = false
    this.saysRestart = false
    this.process = null
    this.installedUnder = null
    this.installedFresh = false
    this.installedCopies = false
    this.keeping = null
    this.reported(null)
    this.changed()
  }
}
