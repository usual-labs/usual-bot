/**
 * Port of UsualUI/Settings/AppPreferences.swift's notification keys, the choices
 * NotificationSettings.swift keeps with `@AppStorage`, and HermesKit/Push/PushSettings.swift's
 * `Choices`: what this browser wants to hear about. Kept per browser (docs/agents/web.md › Storage);
 * the plugin gets a copy with every `PUT /devices/<id>`, so this browser's copy is the one that
 * counts and a device the plugin forgot comes back as it was.
 *
 * Per gateway, also per browser: this browser's device ID with that gateway's plugin, and whether
 * that gateway notifies here at all (Settings › Connection › Notifications). `wipeGateway` deletes
 * those when the gateway is signed out (`GatewayStore.wipe`). Each chat's level and mute are the
 * gateway's (`alertRules.ts`), which replaced this browser's mute list (`mutedKey`).
 */
import { local } from '@/lib/storage'
import type { AgentAlert } from '@/model/chat/cachedThread'
import { Observable } from '@/model/observable'
import { uuid } from '@/gateway/json'

/** Where the choices are kept; tests pass a map. */
export interface ChoiceStore {
  get(key: string): string | null
  set(key: string, value: string | null): void
}

/** The keys the Mac uses (`AppPreferences`), so the words match across the code. */
export const choiceKeys = {
  messages: 'messageNotifications',
  needsYou: 'needsYouNotifications',
  tasks: 'taskNotifications',
  sound: 'notificationSound',
  previews: 'notificationPreviews',
  /** The web's own: this browser hears even while a Mac or iPhone is signed up (the plugin's `always`). */
  always: 'notifyAlways'
} as const

export type Choice = keyof typeof choiceKeys

/** What a `PUT /devices/<id>` carries about this browser's choices (Integrations/usual-bot/README.md). */
export interface DeviceChoices {
  message: boolean
  needs_you: boolean
  previews: boolean
  sound: boolean
  always: boolean
  muted: string[]
}

export const deviceKey = (gatewayId: string) => `pushDevice.${gatewayId}`
/** The mute list this browser kept before the gateway kept each chat's rules; `alertRules.ts` takes it in. */
export const mutedKey = (gatewayId: string) => `muted.${gatewayId}`
export const notifiesKey = (gatewayId: string) => `notifies.${gatewayId}`

export class NotificationChoices extends Observable {
  constructor(private readonly store: ChoiceStore = local) {
    super()
  }

  /** On unless turned off, as `@AppStorage`'s `true` defaults; Always starts off, as the plugin's does. */
  get(choice: Choice): boolean {
    const value = this.store.get(choiceKeys[choice])
    return choice === 'always' ? value === '1' : value !== '0'
  }

  set(choice: Choice, on: boolean) {
    if (this.get(choice) === on) return
    this.store.set(choiceKeys[choice], on ? '1' : '0')
    this.changed()
  }

  /** Port of AgentNotifications.isWanted: background tasks and a goal ending share one switch. */
  isWanted(kind: AgentAlert['kind']): boolean {
    if (kind === 'message') return this.get('messages')
    if (kind === 'needsYou') return this.get('needsYou')
    return this.get('tasks')
  }

  /** Any alert at all, for greying out Sound and Previews as the Mac does. */
  get anyEnabled(): boolean {
    return this.get('messages') || this.get('needsYou') || this.get('tasks')
  }

  /** This browser's choices as the plugin takes them, with the chats silenced here (`ChatAlertRules.silenced`: none once the gateway keeps the rules). */
  device(muted: string[] = []): DeviceChoices {
    return {
      message: this.get('messages'),
      needs_you: this.get('needsYou'),
      previews: this.get('previews'),
      sound: this.get('sound'),
      always: this.get('always'),
      muted: [...muted].sort()
    }
  }

  // MARK: - Per gateway

  /** This browser's ID with the gateway's plugin, made the first time it's asked for. */
  deviceId(gatewayId: string): string {
    const known = this.store.get(deviceKey(gatewayId))
    if (known) return known
    const made = uuid().toLowerCase()
    this.store.set(deviceKey(gatewayId), made)
    return made
  }

  /** One the device got elsewhere: the phone's is its place at the relay. */
  keepDeviceId(gatewayId: string, id: string) {
    this.store.set(deviceKey(gatewayId), id)
  }

  /** The ID without making one: `null` when this browser never had one with the gateway. */
  knownDeviceId(gatewayId: string): string | null {
    return this.store.get(deviceKey(gatewayId))
  }

  /** Whether the gateway notifies this browser at all (Settings › Connection). On unless turned off. */
  notifies(gatewayId: string): boolean {
    return this.store.get(notifiesKey(gatewayId)) !== '0'
  }

  setNotifies(gatewayId: string, on: boolean) {
    if (this.notifies(gatewayId) === on) return
    this.store.set(notifiesKey(gatewayId), on ? null : '0')
    this.changed()
  }

  /** Forgets what this browser kept for a gateway: signed out, here or elsewhere. */
  wipeGateway(gatewayId: string) {
    for (const key of [deviceKey(gatewayId), mutedKey(gatewayId), notifiesKey(gatewayId)]) this.store.set(key, null)
    this.changed()
  }
}

/** This browser's choices. */
export const notificationChoices = new NotificationChoices()

/** A store in memory, for tests and for a browser that refuses storage. */
export function memoryStore(): ChoiceStore & { values: Map<string, string> } {
  const values = new Map<string, string>()
  return {
    values,
    get: (key) => values.get(key) ?? null,
    set: (key, value) => {
      if (value === null) values.delete(key)
      else values.set(key, value)
    }
  }
}
