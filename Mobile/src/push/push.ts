/**
 * Real notifications: the gateway's plugin seals each one for this phone, a relay passes it to Apple
 * without reading it, and the notification extension opens it. A port of HermesKit's `PushRelay.swift`
 * and the device half of `PushSettings.swift`.
 *
 * For one Bot at a time, so the trial and the real app never notify about the same message: the
 * gateway keeps a list of quiet chats for each device, this phone's has every other chat, and the
 * other devices' get this Bot until it's turned off. The real app's Mute wouldn't do: it's for every
 * device, this one included. Or for every chat (`every`), as it will be once this is the only app.
 * What the app says by itself (`outside/notifications.ts`) keeps to the same chats.
 *
 * The relay is the trial's own (`push/wrangler.toml`), as the real one sends to the real app only:
 * Apple refuses its pushes for another bundle ID, and it then forgets the device.
 */
import { local } from '@/lib/storage'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { alertsOf } from '@/model/notifications/alertRules'
import { notificationChoices } from '@/model/notifications/choices'
import { Observable } from '@/model/observable'
import { UsualPlugin } from '@/model/plugin'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { native as answers } from '../../modules/notification-answers'
import { realPush } from '../../modules/notification-answers/push'
import { drawnPicture } from '../outside/pictures'
import { gatewayFetch } from '../phone/api'
import { base64Of } from '../phone/base64'

const relay = 'https://push-trial.usual.dev'
/** The Bot that notifies here, or `every`, by gateway. */
const onKey = 'trial.push.bots'
export const every = '*'
/** The other devices this phone made quiet about it, by gateway, to undo. */
const quietKey = 'trial.push.quiet'

/** A device as the gateway's plugin lists it. */
interface Device {
  id: string
  muted?: string[]
}

/** What the notification extension reads the key from, so its names are the app's. */
interface Registration {
  id: string
  secret: string
  sendKey: string
  sealKey: string
  token: string
  environment: string
}

class Push extends Observable {
  phase: 'off' | 'working' | 'on' | 'failed' = 'off'
  problem: string | null = null
  /** What it waits for before it can be turned on. */
  readonly missing: string[] = realPush?.environment() ? [] : ['a copy signed for Apple’s notifications']
  private gateway: GatewayModel | null = null
  /** What the gateway last heard from this phone: its quiet chats and your choices. */
  private told: string | null = null

  get isAvailable() {
    return realPush !== null && this.missing.length === 0
  }

  listen(app: AppModel) {
    if (!this.isAvailable) return
    let stops: Array<() => void> = []
    const follow = (gateway: GatewayModel | null) => {
      for (const stop of stops) stop()
      stops = []
      this.gateway = gateway?.isDemo ? null : gateway
      this.told = null
      this.show('off')
      if (!this.gateway) return
      const { gateway: followed } = this
      stops = [
        followed.events.on('online', () => {
          this.told = null
          this.keep()
        }),
        followed.subscribe(() => this.keep()),
        alertsOf(followed).subscribe(() => this.keep()),
        notificationChoices.subscribe(() => this.keep())
      ]
      this.keep()
    }
    follow(app.active)
    app.events.on('activeChanged', follow)
  }

  /** Whether this app may say anything about a chat: another app on this phone tells about the rest. */
  hears(gatewayId: string, chat: string): boolean {
    const bot = this.chosen[gatewayId]
    return (bot === every || bot === chat) && notificationChoices.notifies(gatewayId)
  }

  /** The gateway tells this phone about the chat, so the app itself needn't. It does from the first time it was turned on. */
  isPushed(gatewayId: string, chat: string): boolean {
    return this.isAvailable && this.phase !== 'failed' && this.hears(gatewayId, chat)
  }

  /** The Bot that notifies here, or `every`. */
  get bot(): string | null {
    return (this.gateway && this.chosen[this.gateway.id]) ?? null
  }

  private get chosen() {
    return local.getJSON<Record<string, string>>(onKey, {})
  }

  /** Every chat here but the Bot's. For every chat, those the gateway doesn't know are quiet. */
  private quietChats(gateway: GatewayModel, bot: string) {
    if (bot === every) return alertsOf(gateway).silenced()
    return [...gateway.contacts, ...gateway.hiddenBots].map(({ id }) => id).filter((id) => id !== bot)
  }

  /**
   * Signed up again at each connection, as Apple's name for the phone changes at times, when a
   * Bot or room is new, or it would notify here too, and when you choose otherwise. Not before the
   * gateway has said which there are.
   */
  private keep() {
    const { gateway, bot } = this
    if (!gateway?.onlineLink || !bot || this.phase === 'working' || gateway.contacts.length === 0) return
    // Turned off for this gateway: `PushDevice` takes the phone off its list, and it's put back when you turn it on.
    if (!notificationChoices.notifies(gateway.id)) return void (this.told = null)
    if (bot !== every && !gateway.contacts.some(({ id }) => id === bot)) {
      if (this.told === 'gone') return
      this.told = 'gone'
      watch('push.bot_gone')
      return void this.turnOff()
    }
    if (JSON.stringify(this.choices(gateway, bot)) !== this.told) void this.turnOn(bot)
  }

  private choices(gateway: GatewayModel, bot: string) {
    const { always: _, ...choices } = notificationChoices.device(this.quietChats(gateway, bot))
    return choices
  }

  async turnOn(bot: string) {
    const { gateway } = this
    if (!this.isAvailable || !gateway || this.phase === 'working') return
    this.show('working')
    const ms = stopwatch()
    const choices = this.choices(gateway, bot)
    this.told = JSON.stringify(choices)
    try {
      if (!(await answers!.allow())) throw new Error('Notifications are off for Usual Bot Trial. Turn them on in Settings.')
      const mine = await this.signUp()
      await toPlugin(gateway.id, `/devices/${mine.id}`, 'PUT', {
        relay,
        name: 'iPhone (Usual Bot Trial)',
        platform: 'iphone',
        send_key: mine.sendKey,
        seal_key: mine.sealKey,
        ...choices,
        gateway: gateway.id
      })
      notificationChoices.keepDeviceId(gateway.id, mine.id)
      const before = this.chosen[gateway.id]
      if (before && before !== bot) await this.wakeOthers(gateway.id, before)
      local.setJSON(onKey, { ...this.chosen, [gateway.id]: bot })
      const quieted = bot === every ? 0 : await this.quietOthers(gateway.id, bot, mine.id)
      const pictures = await this.keepPictures(gateway, bot)
      watch('push.on', { ms: ms(), every: bot === every, quiet_here: choices.muted.length, quieted, pictures })
      this.show('on')
    } catch (error) {
      watch('problem.push', { words: safeWords(error), ms: ms() })
      this.show('failed', error instanceof Error ? error.message : String(error))
    }
  }

  async turnOff() {
    const { gateway, bot } = this
    if (!gateway || !bot || this.phase === 'working') return
    this.show('working')
    try {
      const mine = await kept()
      if (mine) await toPlugin(gateway.id, `/devices/${mine.id}`, 'DELETE')
      await this.wakeOthers(gateway.id, bot)
      const { [gateway.id]: _, ...rest } = this.chosen
      local.setJSON(onKey, rest)
      watch('push.off')
      this.show('off')
    } catch (error) {
      watch('problem.push_off', { words: safeWords(error) })
      this.show('failed', error instanceof Error ? error.message : String(error))
    }
  }

  /** Signing out: the plugin forgets this phone (`PushDevice.ts`), and the other devices hear about the Bot again. */
  async forget(gatewayId: string) {
    const bot = this.chosen[gatewayId]
    if (!bot) return
    if (bot !== every) await this.wakeOthers(gatewayId, bot)
    const { [gatewayId]: _, ...rest } = this.chosen
    local.setJSON(onKey, rest)
  }

  /** What the notification extension puts on them. */
  private async keepPictures(gateway: GatewayModel, bot: string): Promise<boolean> {
    const bots = [...gateway.contacts, ...gateway.hiddenBots].filter(({ kind, id }) => kind === 'agent' && (bot === every || id === bot))
    const drawn = await Promise.all(bots.map(async (contact) => [contact.id, await drawnPicture(gateway, contact)] as const))
    return realPush!.keepPictures(gateway.id, Object.fromEntries(drawn.flatMap(([id, file]) => (file ? [[id, file]] : []))))
  }

  /** The other devices hear nothing about this Bot; the rest of what they hear stays theirs. */
  private async quietOthers(gatewayId: string, bot: string, mine: string) {
    const kept = local.getJSON<Record<string, string[]>>(quietKey, {})
    const quieted = new Set(kept[gatewayId])
    for (const { id, muted = [] } of await devices(gatewayId)) {
      if (id === mine || muted.includes(bot)) continue
      // Written down first: a quiet device that nobody remembers would stay quiet.
      local.setJSON(quietKey, { ...kept, [gatewayId]: [...quieted.add(id)] })
      await toPlugin(gatewayId, `/devices/${id}`, 'PUT', { muted: [...muted, bot] })
    }
    return quieted.size
  }

  private async wakeOthers(gatewayId: string, bot: string) {
    const { [gatewayId]: quieted = [], ...rest } = local.getJSON<Record<string, string[]>>(quietKey, {})
    for (const { id, muted = [] } of quieted.length > 0 ? await devices(gatewayId) : [])
      if (quieted.includes(id) && muted.includes(bot)) await toPlugin(gatewayId, `/devices/${id}`, 'PUT', { muted: muted.filter((chat) => chat !== bot) })
    local.setJSON(quietKey, rest)
  }

  /** The whole way: gateway, relay, Apple, this phone. */
  async test() {
    const mine = await kept()
    if (!mine || !this.gateway) return
    watch('push.test')
    await toPlugin(this.gateway.id, '/test', 'POST', { device: mine.id }).catch((error: unknown) => this.show('failed', error instanceof Error ? error.message : String(error)))
  }

  /** This phone's place at the relay, made the first time and told when Apple's name for it changes. */
  private async signUp(): Promise<Registration> {
    const environment = realPush!.environment()!
    const token = await realPush!.register()
    const known = await kept()
    const device = { token, environment, wake: true }
    if (known) {
      if (known.token === token && known.environment === environment) return known
      const answer = await fetch(`${relay}/v1/devices/${known.id}`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${known.secret}` }, body: JSON.stringify(device) })
      if (answer.ok) return keep({ ...known, token, environment })
      if (answer.status !== 404) throw new Error(`The push relay answered HTTP ${answer.status}.`)
    }
    const answer = await fetch(`${relay}/v1/devices`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(device) })
    if (!answer.ok) throw new Error(`The push relay answered HTTP ${answer.status}.`)
    const { id, secret, sendKey } = (await answer.json()) as Registration
    return keep({ id, secret, sendKey, sealKey: base64Of(crypto.getRandomValues(new Uint8Array(32))), token, environment })
  }

  private show(phase: Push['phase'], problem: string | null = null) {
    this.phase = phase
    this.problem = problem
    this.changed()
  }
}

export const push = new Push()
GatewayStore.onWipe((gatewayId) => push.forget(gatewayId))

async function kept(): Promise<Registration | null> {
  const text = await realPush?.kept('device')
  return text ? (JSON.parse(text) as Registration) : null
}

async function keep(registration: Registration): Promise<Registration> {
  if (!(await realPush!.keep('device', JSON.stringify(registration)))) throw new Error('This iPhone’s Keychain didn’t take the key.')
  return registration
}

async function devices(gatewayId: string): Promise<Device[]> {
  const { devices } = (await (await toPlugin(gatewayId, '/settings', 'GET')).json()) as { devices: Device[] }
  return devices
}

async function toPlugin(gatewayId: string, place: string, method: string, body?: unknown) {
  const response = await gatewayFetch(gatewayId, UsualPlugin.path + place, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  if (response.ok) return response
  const { detail } = (await response.json().catch(() => ({}))) as { detail?: unknown }
  throw new Error(typeof detail === 'string' ? detail : response.status === 404 ? 'This gateway doesn’t have the Usual Bot plugin.' : `The gateway answered HTTP ${response.status}.`)
}
