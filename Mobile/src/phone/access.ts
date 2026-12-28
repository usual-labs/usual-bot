/**
 * What Bots may use on this iPhone: its calendar, reminders, contacts, location, Health and alarms,
 * through Hermes Mobile's `mobile_*` tools. The part that
 * touches the phone is Swift (`modules/phone-data`). A Bot's request waits on the gateway until this claims and answers it: when a chat shows a phone tool start, screen or not,
 * and when you come back to the app.
 */
import * as SecureStore from 'expo-secure-store'
import { AppState } from 'react-native'
import { GatewayHTTPFailure } from '@/gateway/http'
import { local } from '@/lib/storage'
import type { AppModel } from '@/model/AppModel'
import { profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { native, type Permission, type PhoneKind } from '../../modules/phone-data'
import { until } from '../outside/until'
import { push } from '../push/push'
import { gatewayFetch } from './api'
import { base64Of } from './base64'
import { phoneKey, secureOptions } from './phoneKey'

const path = '/api/plugins/hermes-mobile-app-connector'
const protocolVersion = 2
const tokenHeader = 'X-Hermes-Mobile-Device-Token'
/** How long a reply under way is waited for before a chat's tools change. */
const tellingMs = 10 * 60_000
const reloadMs = 120_000

export interface Choices {
  readsCalendar?: boolean
  addsEvents?: boolean
  readsReminders?: boolean
  changesReminders?: boolean
  contacts?: boolean
  location?: boolean
  readsHealth?: boolean
  logsHealth?: boolean
  alarms?: boolean
  /** Only these of the phone's calendars, chosen in the app before this one. Turning the calendar off and on shares them all. */
  calendars?: string[]
}
type Switch = Exclude<keyof Choices, 'calendars'>
const usesCalendar = (choices: Choices | undefined) => choices?.readsCalendar === true || choices?.addsEvents === true

export const switches: Array<{ key: Switch; title: string; kind: PhoneKind; grant: string }> = [
  { key: 'readsCalendar', title: 'See your calendar', kind: 'calendar', grant: 'calendar.read' },
  { key: 'addsEvents', title: 'Add events', kind: 'calendar', grant: 'calendar.write' },
  { key: 'readsReminders', title: 'See your reminders', kind: 'reminders', grant: 'reminders.read' },
  { key: 'changesReminders', title: 'Add and change reminders', kind: 'reminders', grant: 'reminders.write' },
  { key: 'contacts', title: 'Look up contacts', kind: 'contacts', grant: 'contacts.read' },
  { key: 'location', title: 'See where you are, with the app open', kind: 'location', grant: 'location.read' },
  { key: 'readsHealth', title: 'Read your health data', kind: 'health', grant: 'health.read' },
  { key: 'logsHealth', title: 'Log health data', kind: 'healthLog', grant: 'health.write' },
  { key: 'alarms', title: 'Set alarms and timers', kind: 'alarms', grant: 'alarms.manage' }
]
const operationGrants: Record<string, string> = {
  'calendar.events': 'calendar.read',
  'calendar.create': 'calendar.write',
  'reminders.list': 'reminders.read',
  'reminders.create': 'reminders.write',
  'reminders.complete': 'reminders.write',
  'reminders.update': 'reminders.write',
  'contacts.search': 'contacts.read',
  'location.current': 'location.read',
  'health.summary': 'health.read',
  'health.log': 'health.write',
  'alarms.list': 'alarms.manage',
  'alarms.create': 'alarms.manage',
  'alarms.cancel': 'alarms.manage',
  'timers.start': 'alarms.manage'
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
  /** How often a Bot set or cancelled an alarm or a timer. */
  alarmsSet = 0
  saving = new Set<string>()
  /** By profile: whether the chat that's open knows of the phone yet (`tellChat`). `later`: only a new one will. */
  chats: Record<string, 'telling' | 'told' | 'later'> = {}
  private gateway: GatewayModel | null = null
  private registered = new Set<string>()
  /** By profile: which of the gateway's devices it wakes for that Bot, and whether it does. */
  private wakes = new Map<string, string>()
  /** Their tools changed, and their chats haven't heard. */
  private untold = new Set<string>()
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
    push.subscribe(() => {
      for (const profile of this.registered) void this.letWake(profile)
    })
  }

  private follow(gateway: GatewayModel | null) {
    for (const stop of this.stops) stop()
    this.stops = []
    this.gateway = gateway?.isDemo ? null : gateway
    this.choices = this.gateway ? local.getJSON<Record<string, Choices>>(this.key, {}) : {}
    this.phase = 'unknown'
    this.registered.clear()
    this.wakes.clear()
    this.untold.clear()
    this.chats = {}
    this.changed()
    if (!this.gateway) return
    this.stops = [
      this.gateway.events.on('online', () => {
        this.registered.clear()
        this.wakes.clear()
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
    return `phoneAccess.${this.gateway?.id}`
  }

  private get profiles() {
    return Object.keys(this.choices).filter((profile) => Object.values(this.choices[profile]!).some((value) => value === true))
  }

  /** Turns one thing on or off for a Bot. iOS is asked the first time; refused, it stays off. */
  async set(profile: string, key: Switch, isOn: boolean) {
    if (!native || !this.gateway) return
    this.problem = null
    const { kind } = switches.find((item) => item.key === key)!
    if (isOn && (await native.ask(kind)) !== 'allowed') {
      watch('phone.refused', { kind })
      this.problem = 'iOS doesn’t let Usual Bot use that. Turn it on in Settings › Apps › Usual Bot.'
      return this.changed()
    }
    watch('phone.switch', { what: key, on: isOn })
    // Hermes offers all the phone's tools once anything is shared, but the one that changes reminders.
    if (isOn && (key === 'changesReminders' || !this.profiles.includes(profile))) this.untold.add(profile)
    const now = { ...this.choices[profile], [key]: isOn }
    if (isOn && !usesCalendar(this.choices[profile])) delete now.calendars
    this.choices = { ...this.choices, [profile]: now }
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
    const [permissions, all] = await Promise.all([native!.permissions(), native!.calendars()])
    const only = this.choices[profile]?.calendars
    const calendars = only ? all.filter(({ id }) => only.includes(id)) : all
    const grants = switches.filter(({ key, kind }) => this.choices[profile]?.[key] === true && (permissions as Record<string, Permission>)[kind] === 'allowed').map(({ grant }) => grant)
    const sharesCalendar = grants.some((grant) => grant.startsWith('calendar.')) && calendars.length > 0
    return { grants: sharesCalendar ? grants : grants.filter((grant) => !grant.startsWith('calendar.')), calendars: sharesCalendar ? calendars : [] }
  }

  private async register(profile: string) {
    await this.check()
    if (this.phase !== 'ready') throw new Error(`Hermes Mobile: ${this.phase}`)
    const [{ id, token }, { grants, calendars }, logs] = await Promise.all([credentials(this.gateway!.id), this.scope(profile), native!.healthLogs()])
    const ms = stopwatch()
    await this.call(`/devices/${id}?profile=${encodeURIComponent(profile)}`, {
      method: 'PUT',
      body: {
        name: 'iPhone',
        grants: [...grants].sort(),
        token,
        scope: {
          calendar_ids: calendars.map((calendar) => calendar.id),
          calendars,
          health_metrics: grants.includes('health.read') ? native!.healthMetrics() : [],
          health_write_metrics: grants.includes('health.write') ? logs : [],
          contact_fields: grants.includes('contacts.read') ? ['address', 'birthday', 'email', 'phone'] : []
        },
        features: ['reminders.query', 'reminders.update']
      }
    })
    this.registered.add(profile)
    watch('phone.registered', { grants: grants.length, ms: ms() })
    void this.letWake(profile)
    if (grants.length > 0 && this.untold.delete(profile)) void this.tellChat(profile)
  }

  /** Has the Usual Bot plugin wake this phone when that Bot uses it, as Hermes Mobile's own push reaches Nous's app only. */
  private async letWake(profile: string) {
    const gateway = this.gateway!
    const device = push.deviceOn(gateway.id)
    if (!device || push.phase !== 'on') return
    const phone = this.profiles.includes(profile)
    const now = `${device} ${phone}`
    if (this.wakes.get(profile) === now) return
    this.wakes.set(profile, now)
    const response = await gatewayFetch(gateway.id, `${gateway.plugin.path}/devices/${device}?profile=${encodeURIComponent(profile)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone }) }).catch(() => null)
    watch('phone.wakes', { on: phone, ok: response?.ok ?? false })
    if (!response?.ok) this.wakes.delete(profile)
  }

  /**
   * Hermes settles a chat's tools when it starts, and leaves out the phone's until something is
   * shared: a Bot given the calendar in the middle of a chat looked for it on the gateway instead.
   * Reloading the chat's tools, as Apps does after a change, takes them in.
   */
  private async tellChat(profile: string) {
    const gateway = this.gateway!
    const contact = gateway.contacts.find((bot) => bot.kind === 'agent' && profileOf(bot) === profile)
    // With no chat yet, the first one starts with them.
    if (!contact?.chatId) return
    const say = (now: 'telling' | 'told' | 'later') => {
      if (gateway !== this.gateway) return
      this.chats = { ...this.chats, [profile]: now }
      this.changed()
    }
    say('telling')
    const ms = stopwatch()
    try {
      const thread = gateway.thread(contact)
      if (!thread.isAttached) gateway.openThread(contact)
      // Not under a reply that's running.
      if (!(await until(() => thread.canSend && !thread.state.isRunning, Date.now() + tellingMs))) throw new Error('The chat stayed busy.')
      const answer = await gateway.onlineLink!.request<{ status?: string } | null>('reload.mcp', { session_id: thread.sessionId, profile, confirm: true }, reloadMs)
      if (answer?.status !== 'reloaded') throw new Error(`Hermes said ${answer?.status ?? 'nothing'}.`)
      watch('phone.chat_told', { ms: ms() })
      say('told')
    } catch (error) {
      watch('problem.phone_chat', { words: safeWords(error), ms: ms() })
      say('later')
    }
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
        ? JSON.stringify({ status: 'unavailable', observed_at: new Date().toISOString(), error: 'The user hasn’t shared this with you on their iPhone. They can turn it on in Usual Bot, under What Bots Can Use.' })
        : await native!.run(request.operation, JSON.stringify(request.arguments), grants, calendars.map((calendar) => calendar.id), profile, state === 'active')
    const ran = ms()
    if (operationGrants[request.operation] === 'alarms.manage' && request.operation !== 'alarms.list') {
      this.alarmsSet++
      this.changed()
    }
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
    found = readOrMake(phoneKey(gatewayId))
    known.set(gatewayId, found)
    found.catch(() => known.delete(gatewayId))
  }
  return found
}

async function readOrMake(key: string) {
  const saved = await SecureStore.getItemAsync(key, secureOptions)
  if (saved) return JSON.parse(saved) as { id: string; token: string }
  const token = base64Of(crypto.getRandomValues(new Uint8Array(48))).replaceAll('+', '-').replaceAll('/', '_')
  const made = { id: `usual-${crypto.randomUUID()}`, token }
  await SecureStore.setItemAsync(key, JSON.stringify(made), secureOptions)
  return made
}
