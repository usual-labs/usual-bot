/**
 * Real notifications: the gateway's plugin seals each one for this phone, a relay passes it to Apple
 * without reading it, and the notification extension opens it. A port of HermesKit's `PushRelay.swift`
 * and the device half of `PushSettings.swift`.
 *
 * It needs two things the trial doesn't have yet, and says which: a copy signed for Apple's
 * notifications, and a relay of its own. The real one sends to the real app only: Apple refuses its
 * pushes for another bundle ID, and it then forgets the device.
 */
import { local } from '@/lib/storage'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { UsualPlugin } from '@/model/plugin'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { native as answers } from '../../modules/notification-answers'
import { realPush } from '../../modules/notification-answers/push'
import { avatarFile } from '../avatars'
import { gatewayFetch } from '../phone/api'
import { base64Of } from '../phone/base64'

/** The trial's own relay (`push/wrangler.toml`); empty until there is one. */
const relay = ''
const onKey = 'trial.push'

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
  readonly missing: string[] = [...(realPush?.environment() ? [] : ['a copy signed for Apple’s notifications']), ...(relay ? [] : ['a relay for the trial'])]
  private gateway: GatewayModel | null = null

  get isAvailable() {
    return realPush !== null && this.missing.length === 0
  }

  listen(app: AppModel) {
    if (!this.isAvailable) return
    const follow = (gateway: GatewayModel | null) => {
      this.gateway = gateway?.isDemo ? null : gateway
      gateway?.events.on('online', () => void this.keep())
      void this.keep()
    }
    follow(app.active)
    app.events.on('activeChanged', follow)
    const names = () => void realPush!.keep('gateways', JSON.stringify(Object.fromEntries(app.gateways.map(({ id, name, address }) => [id, name || new URL(address).host]))))
    names()
    app.subscribe(names)
  }

  private get chosen() {
    return local.getJSON<string[]>(onKey, [])
  }

  /** Signed up again at each start, as Apple's name for the phone changes at times. */
  private async keep() {
    if (this.gateway?.onlineLink && this.chosen.includes(this.gateway.id)) await this.turnOn()
  }

  async turnOn() {
    const { gateway } = this
    if (!this.isAvailable || !gateway || this.phase === 'working') return
    this.show('working')
    const ms = stopwatch()
    try {
      if (!(await answers!.allow())) throw new Error('Notifications are off for Usual Bot Trial. Turn them on in Settings.')
      const mine = await this.signUp()
      await toPlugin(gateway.id, `/devices/${mine.id}`, 'PUT', {
        relay,
        name: 'iPhone (Usual Bot Trial)',
        platform: 'iphone',
        send_key: mine.sendKey,
        seal_key: mine.sealKey,
        message: true,
        needs_you: true,
        previews: true,
        sound: true,
        gateway: gateway.id
      })
      local.setJSON(onKey, [...new Set([...this.chosen, gateway.id])])
      await this.keepPictures(gateway)
      watch('push.on', { ms: ms() })
      this.show('on')
    } catch (error) {
      watch('problem.push', { words: safeWords(error), ms: ms() })
      this.show('failed', error instanceof Error ? error.message : String(error))
    }
  }

  async turnOff() {
    const { gateway } = this
    if (!gateway) return
    local.setJSON(
      onKey,
      this.chosen.filter((id) => id !== gateway.id)
    )
    const mine = await kept()
    if (mine) await toPlugin(gateway.id, `/devices/${mine.id}`, 'DELETE').catch(() => undefined)
    watch('push.off')
    this.show('off')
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

  private async keepPictures(gateway: GatewayModel) {
    let shown = 0
    for (const contact of gateway.contacts) if (contact.kind === 'agent' && (await realPush!.keepPicture(gateway.id, contact.id, await avatarFile(contact.id)))) shown++
    watch('push.pictures', { bots: gateway.contacts.length, kept: shown })
  }

  private show(phase: Push['phase'], problem: string | null = null) {
    this.phase = phase
    this.problem = problem
    this.changed()
  }
}

export const push = new Push()

async function kept(): Promise<Registration | null> {
  const text = await realPush?.kept('device')
  return text ? (JSON.parse(text) as Registration) : null
}

async function keep(registration: Registration): Promise<Registration> {
  if (!(await realPush!.keep('device', JSON.stringify(registration)))) throw new Error('This iPhone’s Keychain didn’t take the key.')
  return registration
}

async function toPlugin(gatewayId: string, place: string, method: string, body?: unknown) {
  const response = await gatewayFetch(gatewayId, UsualPlugin.path + place, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  if (response.ok) return
  const { detail } = (await response.json().catch(() => ({}))) as { detail?: unknown }
  throw new Error(typeof detail === 'string' ? detail : response.status === 404 ? 'This gateway doesn’t have the Usual Bot plugin.' : `The gateway answered HTTP ${response.status}.`)
}
