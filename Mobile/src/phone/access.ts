/**
 * What Bots may use on this iPhone: its calendar, reminders, contacts and location, through Hermes
 * Mobile's `mobile_*` tools. A port of HermesKit's `PhoneAccess.swift` and `HermesMobile.swift`; the
 * part that touches the phone is that app's own Swift (`modules/phone-data`). A Bot's request waits on
 * the gateway until this claims and answers it: when a chat shows a phone tool start, screen or not,
 * and when you come back to the app.
 */
import * as SecureStore from 'expo-secure-store'
import { AppState } from 'react-native'
import { GatewayHTTPFailure } from '@/gateway/http'
import { local } from '@/lib/storage'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { native, type Permission, type PhoneKind } from '../../modules/phone-data'
import { gatewayFetch } from './api'
import { base64Of } from './base64'

const path = '/api/plugins/hermes-mobile-app-connector'
const protocolVersion = 2
const tokenHeader = 'X-Hermes-Mobile-Device-Token'
const secureOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }

export interface Choices {
  readsCalendar?: boolean
  addsEvents?: boolean
  readsReminders?: boolean
  changesReminders?: boolean
  contacts?: boolean
  location?: boolean
}

export const switches: Array<{ key: keyof Choices; title: string; kind: PhoneKind; grant: string }> = [
  { key: 'readsCalendar', title: 'See your calendar', kind: 'calendar', grant: 'calendar.read' },
  { key: 'addsEvents', title: 'Add events', kind: 'calendar', grant: 'calendar.write' },
  { key: 'readsReminders', title: 'See your reminders', kind: 'reminders', grant: 'reminders.read' },
  { key: 'changesReminders', title: 'Add and change reminders', kind: 'reminders', grant: 'reminders.write' },
  { key: 'contacts', title: 'Look up contacts', kind: 'contacts', grant: 'contacts.read' },
  { key: 'location', title: 'See where you are, with the app open', kind: 'location', grant: 'location.read' }
]
const operationGrants: Record<string, string> = {
  'calendar.events': 'calendar.read',
  'calendar.create': 'calendar.write',
  'reminders.list': 'reminders.read',
  'reminders.create': 'reminders.write',
  'reminders.complete': 'reminders.write',
  'reminders.update': 'reminders.write',
  'contacts.search': 'contacts.read',
  'location.current': 'location.read'
}

interface PhoneRequest {
  id: string
  operation: string
  arguments: Record<string, unknown>
  lease: string
}

class PhoneAccess extends Observable {
  choices: Record<string, Choices> = {}
  /** `missing`: a Hermes before 0.23.6, or its phone plugin turned off. */
  phase: 'unknown' | 'ready' | 'missing' | 'failed' = 'unknown'
  problem: string | null = null
  saving = new Set<string>()
  private gateway: GatewayModel | null = null
  private registered = new Set<string>()
  private answering = new Map<string, boolean>()
  private stops: Array<() => void> = []

  get isAvailable() {
    return native !== null
  }

  listen(app: AppModel) {
    if (!native) return
    this.follow(app.active)
    app.events.on('activeChanged', (gateway) => this.follow(gateway))
    AppState.addEventListener('change', (state) => state === 'active' && void this.answerAll())
  }

  private follow(gateway: GatewayModel | null) {
    for (const stop of this.stops) stop()
    this.stops = []
    this.gateway = gateway?.isDemo ? null : gateway
    this.choices = this.gateway ? local.getJSON<Record<string, Choices>>(this.key, {}) : {}
    this.phase = 'unknown'
    this.registered.clear()
    this.changed()
    if (!this.gateway) return
    this.stops = [
      this.gateway.events.on('online', () => {
        this.registered.clear()
        void this.answerAll()
      }),
      this.gateway.events.on('event', (event) => {
        const { name } = (event.payload ?? {}) as { name?: unknown }
        if (event.type !== 'tool.start' || typeof name !== 'string' || !name.startsWith('mobile_')) return
        watch('phone.tool', { name })
        void this.answerAll()
      })
    ]
    if (this.gateway.onlineLink) void this.answerAll()
  }

  private get key() {
    return `trial.phoneAccess.${this.gateway?.id}`
  }

  private get profiles() {
    return Object.keys(this.choices).filter((profile) => Object.values(this.choices[profile]!).some(Boolean))
  }

  /** Turns one thing on or off for a Bot. iOS is asked the first time; refused, it stays off. */
  async set(profile: string, key: keyof Choices, isOn: boolean) {
    if (!native || !this.gateway) return
    this.problem = null
    const { kind } = switches.find((item) => item.key === key)!
    if (isOn && (await native.ask(kind)) !== 'allowed') {
      watch('phone.refused', { kind })
      this.problem = 'iOS doesn’t let the trial use that. Turn it on in Settings › Apps › Usual Bot Trial.'
      return this.changed()
    }
    watch('phone.switch', { what: key, on: isOn })
    this.choices = { ...this.choices, [profile]: { ...this.choices[profile], [key]: isOn } }
    local.setJSON(this.key, this.choices)
    this.saving = new Set([...this.saving, profile])
    this.changed()
    try {
      await this.register(profile)
    } catch (error) {
      watch('problem.phone_register', { words: safeWords(error) })
      this.problem = this.phase === 'missing' ? 'This gateway has no Hermes Mobile plugin, which Bots need for this. It comes with Hermes 0.23.6.' : 'The gateway didn’t take the change. Try again.'
    }
    this.saving = new Set([...this.saving].filter((other) => other !== profile))
    this.changed()
  }

  private async call<T>(place: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
    const headers: Record<string, string> = {}
    if (init.body !== undefined) headers['content-type'] = 'application/json'
    if (init.token) headers[tokenHeader] = init.token
    const response = await gatewayFetch(this.gateway!.id, path + place, { method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) })
    const text = await response.text()
    if (!response.ok) throw new GatewayHTTPFailure(response.status, `The gateway answered HTTP ${response.status}.`, text)
    return (text ? JSON.parse(text) : null) as T
  }

  private async check() {
    if (this.phase === 'ready') return
    try {
      const { protocol_version } = await this.call<{ protocol_version?: number }>('/setup')
      this.phase = (protocol_version ?? 0) >= protocolVersion ? 'ready' : 'missing'
    } catch (error) {
      this.phase = error instanceof GatewayHTTPFailure && error.status === 404 ? 'missing' : 'failed'
    }
    watch('phone.plugin', { now: this.phase })
  }

  /** What `profile` shares now, as far as iOS allows. */
  private async scope(profile: string) {
    const [permissions, calendars] = await Promise.all([native!.permissions(), native!.calendars()])
    const grants = switches.filter(({ key, kind }) => this.choices[profile]?.[key] === true && (permissions as Record<string, Permission>)[kind] === 'allowed').map(({ grant }) => grant)
    const sharesCalendar = grants.some((grant) => grant.startsWith('calendar.')) && calendars.length > 0
    return { grants: sharesCalendar ? grants : grants.filter((grant) => !grant.startsWith('calendar.')), calendars: sharesCalendar ? calendars : [] }
  }

  private async register(profile: string) {
    await this.check()
    if (this.phase !== 'ready') throw new Error(`Hermes Mobile: ${this.phase}`)
    const [{ id, token }, { grants, calendars }] = await Promise.all([credentials(this.gateway!.id), this.scope(profile)])
    const ms = stopwatch()
    await this.call(`/devices/${id}?profile=${encodeURIComponent(profile)}`, {
      method: 'PUT',
      body: {
        name: 'iPhone (Usual Bot Trial)',
        grants: [...grants].sort(),
        token,
        scope: { calendar_ids: calendars.map((calendar) => calendar.id), calendars, health_metrics: [], contact_fields: grants.includes('contacts.read') ? ['address', 'birthday', 'email', 'phone'] : [] },
        features: ['reminders.query', 'reminders.update']
      }
    })
    this.registered.add(profile)
    watch('phone.registered', { grants: grants.length, ms: ms() })
  }

  /** Claims and answers what every Bot with access asked for. */
  async answerAll() {
    if (!native || !this.gateway?.onlineLink) return
    await Promise.all(this.profiles.map((profile) => this.answer(profile)))
  }

  /** A push said a Bot asked for something: the app has just started, so the gateway may not be connected yet. */
  async answerWoken(deadline: number) {
    while (!this.gateway?.onlineLink && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100))
    await this.answerAll()
  }

  private async answer(profile: string) {
    // Asked again while answering: something may have come in after the last claim.
    if (this.answering.has(profile)) return this.answering.set(profile, true)
    try {
      do {
        this.answering.set(profile, false)
        if (!this.registered.has(profile)) await this.register(profile)
        // The tool says it starts a moment before its request is there to claim.
        for (const waitMs of [0, 300, 900]) {
          if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs))
          for (let claimed = await this.claim(profile); claimed.length > 0; claimed = claimed.length < 4 ? [] : await this.claim(profile)) for (const request of claimed) await this.run(request, profile)
        }
      } while (this.answering.get(profile))
    } catch (error) {
      watch('problem.phone_answer', { words: safeWords(error) })
    } finally {
      this.answering.delete(profile)
    }
  }

  private async claim(profile: string): Promise<PhoneRequest[]> {
    const { id, token } = await credentials(this.gateway!.id)
    const claim = () => this.call<{ requests?: PhoneRequest[] }>(`/devices/${id}/pending?profile=${encodeURIComponent(profile)}`, { method: 'POST', token })
    try {
      return (await claim()).requests ?? []
    } catch (error) {
      if (!(error instanceof GatewayHTTPFailure && error.status === 403)) throw error
      // The gateway doesn't know this phone for that Bot any more.
      await this.register(profile)
      return (await claim()).requests ?? []
    }
  }

  private async run(request: PhoneRequest, profile: string) {
    const ms = stopwatch()
    const { grants, calendars } = await this.scope(profile)
    const grant = operationGrants[request.operation]
    const state = AppState.currentState
    const result =
      grant !== undefined && !grants.includes(grant)
        ? JSON.stringify({ status: 'unavailable', observed_at: new Date().toISOString(), error: 'The user hasn’t shared this with you on their iPhone. They can turn it on in Usual Bot Trial, under What Bots Can Use.' })
        : await native!.run(request.operation, JSON.stringify(request.arguments), grants, calendars.map((calendar) => calendar.id), state === 'active')
    const ran = ms()
    const { id, token } = await credentials(this.gateway!.id)
    await this.call(`/devices/${id}/results/${encodeURIComponent(request.id)}?profile=${encodeURIComponent(profile)}`, { method: 'POST', token, body: { lease: request.lease, result: JSON.parse(result) as unknown } })
    watch('phone.answered', { what: request.operation, status: (JSON.parse(result) as { status: string }).status, phone_ms: ran, ms: ms(), app: state })
  }
}

export const phoneAccess = new PhoneAccess()

const known = new Map<string, Promise<{ id: string; token: string }>>()

/** This phone as Hermes Mobile knows it on one gateway: made here, kept in the Keychain, sent only there. */
function credentials(gatewayId: string): Promise<{ id: string; token: string }> {
  let found = known.get(gatewayId)
  if (!found) {
    found = readOrMake(`phoneAccess.${gatewayId.replace(/[^\w.-]/g, '_')}`)
    known.set(gatewayId, found)
    found.catch(() => known.delete(gatewayId))
  }
  return found
}

async function readOrMake(key: string) {
  const saved = await SecureStore.getItemAsync(key, secureOptions)
  if (saved) return JSON.parse(saved) as { id: string; token: string }
  const token = base64Of(crypto.getRandomValues(new Uint8Array(48))).replaceAll('+', '-').replaceAll('/', '_')
  const made = { id: `usual-trial-${crypto.randomUUID()}`, token }
  await SecureStore.setItemAsync(key, JSON.stringify(made), secureOptions)
  return made
}
