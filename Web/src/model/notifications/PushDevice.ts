/**
 * Port of HermesKit/Push/PushSettings.swift for a browser: how the gateway reaches this browser
 * when no tab of it is in front. The `usual-bot` plugin (0.21.0 and later) sends Web Push itself,
 * encrypted for this browser and signed with the gateway's own key, straight to the browser's push
 * service; Usual's relay isn't involved (Integrations/usual-bot/README.md › Push to a browser).
 *
 * Each browser is a device: its ID is made once per browser and gateway (`NotificationChoices`),
 * and every load sends the gateway its subscription and choices again, as browsers renew
 * subscriptions and the plugin forgets one that ended. The plugin reads which gateway it is
 * (`GatewayModel.plugin`); this adds the browser's side.
 */
import { describeError } from '@/gateway/errors'
import { GatewayHTTPFailure, type GatewayHTTP } from '@/gateway/http'
import { type NotificationChoices, notificationChoices } from '@/model/notifications/choices'
import { browserPush, type Permission, type PushPlatform, type PushSupport } from '@/model/notifications/platform'
import { Observable } from '@/model/observable'
import { isOlderPlugin, type PluginStatus, UsualPlugin } from '@/model/plugin'

/** The plugin version that first sent Web Push. */
export const webPushSince = '0.21.0'

/** How long a sign-up stands before another read of the plugin sends it again. */
const signUpAgainAfterMs = 60_000

export type DeviceStatus =
  /** Reading the plugin, or adding this browser to it. */
  | 'checking'
  /** The gateway doesn't have the plugin. */
  | 'noPlugin'
  /** The plugin is older than 0.21.0: it pushes only to Macs and iPhones. */
  | 'oldPlugin'
  /** The plugin couldn't be read (`problem`). */
  | 'failed'
  /** You turned this gateway's notifications off in this browser (Settings › Connection). */
  | 'off'
  /** This browser can't take Web Push here (`support` says why). */
  | 'unavailable'
  /** Notifications aren't allowed yet: the page asks when you choose to turn them on. */
  | 'askPermission'
  /** Notifications are blocked for this site in the browser's settings. */
  | 'blocked'
  | 'adding'
  /** The gateway pushes to this browser. */
  | 'connected'
  /** Adding this browser failed (`problem`); Try Again. */
  | 'notAdded'

export interface PushDeviceOptions {
  gatewayId: string
  plugin: PluginStatus
  /** The gateway's HTTP API while it's reachable. */
  http: () => GatewayHTTP | null
  choices?: NotificationChoices
  platform?: PushPlatform
  /** The chats silenced in this browser, for a plugin that doesn't keep each chat's rules (`ChatAlertRules.silenced`). */
  silenced?: () => string[]
}

/** What the plugin answers about a device (`GET /settings`, `PUT /devices/<id>`). */
export interface SavedDevice {
  id?: string
  platform?: string
  name?: string
  gateway?: string
  always?: boolean
  muted?: string[]
}

export class PushDevice extends Observable {
  readonly gatewayId: string
  status: DeviceStatus = 'checking'
  problem: string | null = null
  support: PushSupport
  permission: Permission
  /** The device as the plugin last answered. */
  saved: SavedDevice | null = null
  /** Changes stay here, as if the gateway took them. */
  isDemo = false

  private readonly plugin: PluginStatus
  private readonly http: () => GatewayHTTP | null
  readonly choices: NotificationChoices
  private readonly platform: PushPlatform
  private readonly silenced: () => string[]
  private connecting: Promise<void> | null = null
  private saving: { json: string; promise: Promise<void> } | null = null
  private signedUpAt = 0
  private refreshing: Promise<void> | null = null
  private refreshAgain = false
  /** The device ID last taken off the gateway, so a second look before the plugin is read again doesn't send it twice. */
  private removedId: string | null = null
  /** The device ID this page signed up, which the plugin's list, read before, doesn't have yet. */
  private addedId: string | null = null
  /** The choices last sent, so a change to another gateway's mutes doesn't send these again. */
  private sentChoices: string | null = null

  constructor(options: PushDeviceOptions) {
    super()
    this.gatewayId = options.gatewayId
    this.plugin = options.plugin
    this.http = options.http
    this.choices = options.choices ?? notificationChoices
    this.platform = options.platform ?? browserPush
    this.silenced = options.silenced ?? (() => [])
    this.support = this.platform.support()
    this.permission = this.platform.permission()
  }

  /** This browser's ID with the gateway's plugin. */
  get deviceId(): string {
    return this.choices.deviceId(this.gatewayId)
  }

  /** The gateway pushes here, so this page's own alerts would say it twice (`PushSettings.isActive`). */
  get isActive(): boolean {
    return this.status === 'connected'
  }

  /**
   * Whether the plugin pushes a message to this browser now (`webpush.heard`): while you're using
   * it, when no Mac or iPhone is signed up, or when it hears always. Otherwise the page alerts by
   * itself, or a tab left open while you use your phone would hear nothing.
   */
  pushesNow(inUse: boolean): boolean {
    if (!this.isActive) return false
    if (inUse || this.choices.get('always')) return true
    return !(this.plugin.settings?.devices ?? []).some((device) => device.platform !== 'web')
  }

  /** Where the plugin answers: `usual-bot`'s routes (an old `usual-push` has no Web Push). */
  private get path(): string {
    return this.plugin.path
  }

  /**
   * Works out where this browser stands, and adds it to the gateway when it can: port of
   * `refresh` and `connectIfNeeded`. Called on load, when the plugin is read again, and when a
   * choice that decides it changes.
   */
  refresh(): Promise<void> {
    // One at a time: a choice and the plugin often change together. A call meanwhile looks again after.
    if (this.refreshing) {
      this.refreshAgain = true
      return this.refreshing
    }
    this.refreshing = (async () => {
      do {
        this.refreshAgain = false
        await this.check()
      } while (this.refreshAgain)
    })().finally(() => {
      this.refreshing = null
    })
    return this.refreshing
  }

  private async check(): Promise<void> {
    if (this.isDemo) return this.showDemo()
    this.support = this.platform.support()
    this.permission = this.platform.permission()
    const plugin = this.plugin
    if (!this.choices.notifies(this.gatewayId)) {
      // Turned off here: a device the gateway still has (a failed removal) goes now.
      const known = this.choices.knownDeviceId(this.gatewayId)
      const listed =
        known !== null && known !== this.removedId && (known === this.addedId || plugin.settings?.devices.some((device) => device.id === known) === true)
      this.set(listed ? 'checking' : 'off')
      if (listed) await this.remove()
      return this.set('off')
    }
    if (plugin.phase === 'loading') return this.set('checking')
    if (plugin.phase === 'notInstalled') return this.set('noPlugin')
    if (plugin.phase === 'failed') return this.set('failed', plugin.failure)
    if (isOlderPlugin(plugin.pluginVersion, webPushSince)) return this.set('oldPlugin')
    if (this.support !== 'ready') return this.set('unavailable')
    if (this.permission === 'denied') return this.set('blocked')
    if (this.permission !== 'granted') return this.set('askPermission')
    // Signed up a moment ago, and the plugin, read again since, still lists this browser: once a
    // load is enough to keep the subscription fresh (Settings › Plugins reads the plugin again).
    const listed = plugin.settings?.devices.some((device) => device.id === this.deviceId) === true
    if (this.status === 'connected' && listed && Date.now() - this.signedUpAt < signUpAgainAfterMs) return
    await this.connect()
  }

  /** Turn On Notifications: asks the browser, from a click, then adds this browser. */
  async enable(): Promise<void> {
    this.permission = await this.platform.requestPermission().catch(() => this.platform.permission())
    this.changed()
    await this.refresh()
  }

  /** Signs this browser up, or again: the gateway's key, this browser's subscription, its choices. */
  private connect(): Promise<void> {
    this.connecting ??= this.signUp().finally(() => {
      this.connecting = null
    })
    return this.connecting
  }

  private async signUp() {
    const http = this.http()
    if (!http) return
    if (this.status !== 'connected') this.set('adding')
    let key: string
    try {
      key = (await http<{ key?: string }>(`${this.path}/web-push`))?.key ?? ''
      if (!key) throw new Error('The gateway didn’t give a key to sign this browser up with.')
    } catch (error) {
      if (error instanceof GatewayHTTPFailure && error.status === 404) return this.set('oldPlugin')
      return this.set('notAdded', describeError(error))
    }
    let subscription: PushSubscriptionJSON
    try {
      subscription = await this.platform.subscribe(this.gatewayId, this.deviceId, key)
    } catch (error) {
      return this.set('notAdded', subscribeProblem(error))
    }
    const choices = this.choices.device(this.silenced())
    try {
      const saved = await http<SavedDevice>(`${this.path}/devices/${encodeURIComponent(this.deviceId)}`, {
        method: 'PUT',
        body: { platform: 'web', name: this.platform.deviceName(), gateway: this.gatewayId, subscription: { endpoint: subscription.endpoint, keys: subscription.keys }, ...choices }
      })
      this.saved = saved ?? null
      this.sentChoices = JSON.stringify(choices)
      this.removedId = null
      this.addedId = this.deviceId
      this.signedUpAt = Date.now()
      this.set('connected')
    } catch (error) {
      this.set('notAdded', describeError(error))
    }
  }

  /** Sends this browser's choices when they changed: Settings › Notifications, or a chat silenced here for a plugin that doesn't keep rules. */
  saveChoices(): Promise<void> {
    const choices = this.choices.device(this.silenced())
    const json = JSON.stringify(choices)
    // The same change already on its way (Settings sends it, and the center hears the choice): wait for that one.
    if (this.saving?.json === json) return this.saving.promise
    // Not signed up yet: signing up sends them all.
    if (json === this.sentChoices || this.isDemo || this.status !== 'connected') return Promise.resolve()
    const http = this.http()
    if (!http) return Promise.resolve()
    const promise = (async () => {
      // Left out, a field stays as it was: these are the whole of this browser's choices.
      const saved = await http<SavedDevice>(`${this.path}/devices/${encodeURIComponent(this.deviceId)}`, { method: 'PUT', body: choices })
      this.saved = saved ?? this.saved
      this.sentChoices = json
      this.changed()
    })().finally(() => {
      if (this.saving?.promise === promise) this.saving = null
    })
    this.saving = { json, promise }
    return promise
  }

  /** Asks the gateway to push a test to this browser, the whole way: gateway, push service, browser. */
  async sendTest(): Promise<void> {
    if (this.isDemo) return
    const http = this.http()
    if (!http) throw new Error('Not connected to the gateway. Try again once it’s back.')
    try {
      await http(`${this.path}/test`, { method: 'POST', body: { device: this.deviceId } })
    } catch (error) {
      // The gateway forgot this browser (its push service said the subscription ended): sign up again.
      if (error instanceof GatewayHTTPFailure && error.status === 404) void this.refresh()
      throw error
    }
  }

  /** Turned off here (Settings › Connection): the gateway stops pushing to this browser. */
  async turnOff(): Promise<void> {
    this.choices.setNotifies(this.gatewayId, false)
    await this.refresh()
  }

  async turnOn(): Promise<void> {
    this.choices.setNotifies(this.gatewayId, true)
    await this.refresh()
  }

  private async remove() {
    const http = this.http()
    const known = this.choices.knownDeviceId(this.gatewayId)
    if (!http || !known || this.isDemo) return
    const removed = await http(`${this.path}/devices/${encodeURIComponent(known)}`, { method: 'DELETE' }).then(
      () => true,
      () => false
    )
    if (removed) {
      this.removedId = known
      this.addedId = null
    }
    this.saved = null
    this.sentChoices = null
    await this.platform.unsubscribe(this.gatewayId).catch(() => undefined)
  }

  /** The demo: as if the gateway pushed here, with nowhere to send to; `?demo-plugin-update` shows the old plugin's state. */
  showDemo() {
    this.isDemo = true
    this.support = 'ready'
    this.set(isOlderPlugin(this.plugin.pluginVersion, webPushSince) ? 'oldPlugin' : 'connected')
  }

  private set(status: DeviceStatus, problem: string | null = null) {
    if (this.status === status && this.problem === problem) return
    this.status = status
    this.problem = problem
    this.changed()
  }
}

/** What a browser's refusal to subscribe means, in words. */
export function subscribeProblem(error: unknown): string {
  const name = error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError') return 'This browser didn’t allow notifications for Usual Bot. Allow them in its site settings, then try again.'
  if (name === 'AbortError' || name === 'NotSupportedError') return 'This browser’s push service didn’t answer, so this browser can’t get notifications right now. Try again later, or in another browser.'
  return `This browser couldn’t sign up for notifications. ${error instanceof Error ? error.message : ''}`.trim()
}

/**
 * Takes this browser off a gateway it's signing out of (`PushSettings.forget`): the plugin forgets
 * the device, and the subscription ends so nothing more can reach it. Done before our server
 * signs out, while the gateway still answers; a gateway that no longer does (a sign-in that ended,
 * signed out in another browser) learns when the push service tells it the subscription is gone.
 */
export async function forgetBrowser(gatewayId: string, http: GatewayHTTP, choices: NotificationChoices = notificationChoices, platform: PushPlatform = browserPush, timeoutMs = 4_000) {
  const known = choices.knownDeviceId(gatewayId)
  if (known) {
    const removal = http(`${UsualPlugin.path}/devices/${encodeURIComponent(known)}`, { method: 'DELETE' }).catch(() => undefined)
    await Promise.race([removal, new Promise((resolve) => setTimeout(resolve, timeoutMs))])
  }
  await platform.unsubscribe(gatewayId).catch(() => undefined)
  choices.wipeGateway(gatewayId)
}
