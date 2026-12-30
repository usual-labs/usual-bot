/**
 * How much room each Bot and Hermes itself take on the gateway's disk, for Settings › Storage, as the
 * Usual Bot plugin measures it (`dashboard/storage_api.py`). It answers with its last measurement and
 * takes a minute or two over a new one, so this asks again until that's in.
 */
import { useEffect } from 'react'
import { describeError } from '@/gateway/errors'
import { GatewayHTTPFailure } from '@/gateway/http'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable, useModel } from '@/model/observable'

export type StorageKind = 'chats' | 'files' | 'skills' | 'temporary' | 'other'

export interface BotStorage {
  profile: string
  name: string
  /** `null` for a profile that isn't one of the Bots here. */
  contact: Contact | null
  bytes: number
  /** What it goes to, most first, without what takes nothing. */
  parts: Array<{ kind: StorageKind; bytes: number }>
}

/** `unsupported`: no plugin on the gateway, or one from before it measured storage. */
export type StoragePhase = 'loading' | 'ready' | 'unsupported' | 'failed'

/** The plugin's answer. */
export interface StorageReading {
  measuring: boolean
  /** In seconds since 1970; `null` until the first is whole. */
  measured_at: number | null
  bots: Array<{ bot: string; bytes: number } & Partial<Record<StorageKind, number>>>
  /** `null` while the first measurement has only the Bots. */
  hermes: number | null
  free: number | null
}

export const storageWords = {
  total: 'Total',
  byBot: 'By Bot',
  shared: 'Shared',
  hermes: 'Hermes itself',
  hermesNote: 'Program, tools and backups',
  measuring: 'Measuring…',
  freeUp: 'Ask Hermes to Free Up Space',
  parts: 'What takes the space',
  offline: 'You’re offline. Storage shows when the gateway is back.',
  noPlugin: 'Install the Usual Bot plugin to see storage.',
  oldPlugin: 'Update the Usual Bot plugin to see storage.'
} as const

/** What the main Bot is asked, which the person reads before it goes. */
export const freeUpRequest = 'Free up space on this computer. Look for old Hermes versions, caches, logs and backups you no longer need, and tell me how much each would free.'

export const storageKinds: Record<StorageKind, string> = {
  chats: 'Chats and memory',
  files: 'Files',
  skills: 'Skills',
  temporary: 'Logs and temporary files',
  other: 'Everything else'
}

const kinds = Object.keys(storageKinds) as StorageKind[]
const askAgain = 3_000

export class GatewayStorage extends Observable {
  phase: StoragePhase = 'loading'
  failure: string | null = null
  private reading: StorageReading | null = null
  private watchers = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private asking = false

  constructor(
    private readonly contacts: () => Contact[],
    private readonly fetch: () => Promise<StorageReading>
  ) {
    super()
  }

  get isMeasuring(): boolean {
    return this.reading?.measuring ?? false
  }

  /** In ms since 1970. */
  get measuredAt(): number | null {
    const at = this.reading?.measured_at
    return typeof at === 'number' ? at * 1000 : null
  }

  /** "Measured at 14:20.", or on which day when it wasn't today. */
  get measuredWords(): string | undefined {
    if (this.measuredAt === null) return undefined
    const at = new Date(this.measuredAt)
    const isToday = at.toDateString() === new Date().toDateString()
    const when = at.toLocaleString(undefined, { hour: 'numeric', minute: '2-digit', ...(isToday ? {} : { day: 'numeric', month: 'short' }) })
    return `Measured ${isToday ? 'at ' : ''}${when}.${this.isMeasuring ? ' Measuring again…' : ''}`
  }

  /** What's left on the gateway's disk. */
  get free(): number | null {
    return this.reading?.free ?? null
  }

  get hermes(): number | null {
    return this.reading?.hermes ?? null
  }

  /** Every Bot's together. */
  get botBytes(): number {
    return (this.reading?.bots ?? []).reduce((sum, { bytes }) => sum + bytes, 0)
  }

  /** `null` until Hermes itself is measured too: half a total would read as the whole. */
  get total(): number | null {
    return this.hermes === null ? null : this.botBytes + this.hermes
  }

  /** The Bots, most first. */
  get bots(): BotStorage[] {
    const contacts = new Map(this.contacts().map((contact) => [profileOf(contact), contact]))
    return (this.reading?.bots ?? [])
      .map((bot) => {
        const contact = contacts.get(bot.bot) ?? null
        const parts = kinds.map((kind) => ({ kind, bytes: bot[kind] ?? 0 })).filter(({ bytes }) => bytes > 0)
        // Everything else comes last, whatever its size.
        parts.sort((a, b) => Number(a.kind === 'other') - Number(b.kind === 'other') || b.bytes - a.bytes)
        return { profile: bot.bot, name: contact?.name ?? bot.bot, contact, bytes: bot.bytes, parts }
      })
      .sort((a, b) => b.bytes - a.bytes || (a.name < b.name ? -1 : 1))
  }

  /** While a page shows it: reads it now, and again until a measurement that's running is in. Answers how to stop. */
  follow(): () => void {
    this.watchers += 1
    void this.refresh()
    let isOver = false
    return () => {
      if (isOver) return
      isOver = true
      this.watchers -= 1
      if (this.watchers === 0 && this.timer !== null) {
        clearTimeout(this.timer)
        this.timer = null
      }
    }
  }

  async refresh() {
    if (this.asking) return
    this.asking = true
    try {
      this.reading = await this.fetch()
      const hasNothing = !this.reading.measuring && this.reading.measured_at === null
      this.phase = hasNothing ? 'failed' : 'ready'
      this.failure = hasNothing ? 'Hermes’s log says why.' : null
    } catch (error) {
      if (error instanceof GatewayHTTPFailure && (error.status === 404 || error.status === 405)) this.phase = 'unsupported'
      // Numbers already up stay.
      else if (this.phase !== 'ready') {
        this.phase = 'failed'
        this.failure = describeError(error)
      }
    }
    this.asking = false
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = this.isMeasuring && this.watchers > 0 ? setTimeout(() => void this.refresh(), askAgain) : null
    this.changed()
  }
}

/** The gateway's storage, read while a page shows it, and again when the gateway or its plugin comes back newer. */
export function useStorage(gateway: GatewayModel, storage: GatewayStorage): GatewayStorage {
  const online = gateway.linkState.kind === 'online'
  const { pluginVersion } = useModel(gateway.plugin)
  useEffect(() => (online ? storage.follow() : undefined), [storage, online, pluginVersion])
  return useModel(storage)
}

/** Why there are no numbers to show; `null` while they're here or on their way. */
export function storageProblem(gateway: GatewayModel, storage: GatewayStorage): string | null {
  if (storage.phase === 'ready') return null
  if (gateway.linkState.kind === 'offline') return storageWords.offline
  if (storage.phase === 'unsupported') return gateway.plugin.phase === 'notInstalled' ? storageWords.noPlugin : storageWords.oldPlugin
  return storage.phase === 'failed' ? `Couldn’t measure storage. ${storage.failure ?? ''}`.trim() : null
}
