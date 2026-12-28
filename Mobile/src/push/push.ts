/**
 * Notifications through Apple, for when the app isn't running: the gateway's plugin seals each one for
 * this phone, Usual's relay (`Services/push-relay`) passes it on without reading it, and the
 * notification extension opens it.
 *
 * The phone has one place at the relay. Each gateway's plugin has it on its list of devices, with
 * what you want to hear about and the chats you silenced.
 */
import { local } from '@/lib/storage'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { alertsOf } from '@/model/notifications/alertRules'
import { notificationChoices } from '@/model/notifications/choices'
import { Observable } from '@/model/observable'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { realPush } from '../../modules/notification-answers/push'
import { gatewayFetch } from '../phone/api'
import { base64Of } from '../phone/base64'

const relay = 'https://push.usual.dev'
/** The gateway has this phone on its list. */
const onListKey = (gatewayId: string) => `pushed.${gatewayId}`
/** What `told` says of a gateway whose notifications are off. */
const off = 'off'
const appleMs = 30_000

/** As the app before this one kept it, whose place this phone took over: the notification extension reads the seal key by these names. */
interface Registration {
  id: string
  secret: string
  sendKey: string
  sealKey: string
  token: string
  environment: string
  wakes?: boolean
}

class Push extends Observable {
  phase: 'off' | 'working' | 'on' | 'failed' = 'off'
  problem: string | null = null
  private gateway: GatewayModel | null = null
  /** What the gateway last heard from this phone: its silenced chats and your choices. */
  private told: string | null = null
  private isTelling = false

  /** Not in a copy that isn't signed for Apple's notifications, the Simulator's among them. */
  get isAvailable() {
    return (realPush?.environment() ?? null) !== null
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
      const keep = () => void this.keep()
      stops = [followed.events.on('online', () => this.tryAgain()), followed.subscribe(keep), followed.plugin.subscribe(keep), alertsOf(followed).subscribe(keep), notificationChoices.subscribe(keep)]
      keep()
    }
    follow(app.active)
    app.events.on('activeChanged', follow)
  }

  /** The gateway tells this phone, so the app itself needn't. */
  isPushed(gatewayId: string): boolean {
    return this.isAvailable && this.phase !== 'failed' && notificationChoices.notifies(gatewayId) && local.get(onListKey(gatewayId)) !== null
  }

  /** This phone's ID with a gateway that pushes to it. */
  deviceOn(gatewayId: string): string | null {
    return this.isPushed(gatewayId) ? notificationChoices.knownDeviceId(gatewayId) : null
  }

  tryAgain() {
    this.told = null
    void this.keep()
  }

  /**
   * Told again at each connection, as Apple's name for the phone changes at times, and when you
   * choose otherwise. What failed waits for the next of those, or for Try Again.
   */
  private async keep() {
    const { gateway } = this
    if (!gateway?.onlineLink || !gateway.plugin.isInstalled || this.isTelling) return
    const choices = notificationChoices.device(alertsOf(gateway).silenced())
    const wanted = notificationChoices.notifies(gateway.id) ? JSON.stringify(choices) : off
    if (wanted === this.told) return
    this.told = wanted
    this.isTelling = true
    if (this.phase !== 'on') this.show('working')
    const ms = stopwatch()
    try {
      if (wanted === off) await this.leave(gateway)
      else await this.join(gateway, choices)
      watch(wanted === off ? 'push.off' : 'push.on', { ms: ms(), silenced: choices.muted.length })
      if (gateway === this.gateway) this.show(wanted === off ? 'off' : 'on')
    } catch (error) {
      watch('problem.push', { words: safeWords(error), ms: ms() })
      if (gateway === this.gateway) this.show('failed', error instanceof Error ? error.message : String(error))
    }
    this.isTelling = false
    // You may have chosen otherwise, or another gateway, meanwhile.
    void this.keep()
  }

  private async join(gateway: GatewayModel, choices: ReturnType<typeof notificationChoices.device>) {
    const mine = await signUp()
    await toPlugin(gateway, `/devices/${mine.id}`, 'PUT', { relay, name: 'iPhone', platform: 'iphone', send_key: mine.sendKey, seal_key: mine.sealKey, ...choices, gateway: gateway.id })
    notificationChoices.keepDeviceId(gateway.id, mine.id)
    local.set(onListKey(gateway.id), '1')
  }

  private async leave(gateway: GatewayModel) {
    const mine = await kept()
    if (mine) await toPlugin(gateway, `/devices/${mine.id}`, 'DELETE')
    local.set(onListKey(gateway.id), null)
  }

  /** The whole way: gateway, relay, Apple, this phone. */
  async test() {
    const mine = await kept()
    if (!mine || !this.gateway) return
    watch('push.test')
    await toPlugin(this.gateway, '/test', 'POST', { device: mine.id })
  }

  private show(phase: Push['phase'], problem: string | null = null) {
    if (phase === this.phase && problem === this.problem) return
    this.phase = phase
    this.problem = problem
    this.changed()
  }
}

export const push = new Push()
// The gateway itself hears it from `leaveGateway`.
GatewayStore.onWipe((gatewayId) => local.set(onListKey(gatewayId), null))

/** This phone's place at the relay, made the first time and told when Apple's name for it changes. */
async function signUp(): Promise<Registration> {
  const environment = realPush!.environment()!
  const token = await Promise.race([realPush!.register(), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Apple didn’t answer. Try again later.')), appleMs))])
  const known = await kept()
  // Woken for each message, to load its chat before you tap it.
  const body = JSON.stringify({ token, environment, wake: true })
  if (known) {
    if (known.token === token && known.environment === environment && known.wakes) return known
    const answer = await toRelay(`/${known.id}`, { method: 'PUT', headers: { authorization: `Bearer ${known.secret}` }, body })
    if (answer.ok) return keep({ ...known, token, environment, wakes: true })
    // It forgot this phone, whose old name Apple said was gone: start again.
    if (answer.status !== 404) throw new Error(`The push relay answered HTTP ${answer.status}.`)
  }
  const answer = await toRelay('', { method: 'POST', body })
  if (!answer.ok) throw new Error(`The push relay answered HTTP ${answer.status}.`)
  const { id, secret, sendKey } = (await answer.json()) as Registration
  return keep({ id, secret, sendKey, sealKey: base64Of(crypto.getRandomValues(new Uint8Array(32))), token, environment, wakes: true })
}

async function toRelay(place: string, init: { method: string; headers?: Record<string, string>; body: string }) {
  try {
    return await fetch(`${relay}/v1/devices${place}`, { ...init, headers: { 'content-type': 'application/json', ...init.headers } })
  } catch {
    throw new Error('Couldn’t reach the push relay. Try again later.')
  }
}

async function kept(): Promise<Registration | null> {
  const text = await realPush?.kept('device')
  return text ? (JSON.parse(text) as Registration) : null
}

async function keep(registration: Registration): Promise<Registration> {
  if (!(await realPush!.keep('device', JSON.stringify(registration)))) throw new Error('This iPhone’s Keychain didn’t take the key.')
  return registration
}

async function toPlugin(gateway: GatewayModel, place: string, method: string, body?: unknown) {
  const response = await gatewayFetch(gateway.id, gateway.plugin.path + place, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  if (response.ok) return
  const { detail } = (await response.json().catch(() => ({}))) as { detail?: unknown }
  throw new Error(typeof detail === 'string' ? detail : `The gateway answered HTTP ${response.status}.`)
}
