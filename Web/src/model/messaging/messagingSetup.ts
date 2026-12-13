/**
 * Port of HermesKit/Messaging/MessagingSetup.swift: connecting Telegram or WhatsApp with Hermes's
 * own onboarding routes. Telegram: Hermes's setup service makes a bot from a link you open in
 * Telegram, and Hermes receives its token itself, so the page never sees it. WhatsApp: Hermes links
 * as a device from a code you scan in WhatsApp. Connecting saves the setup and restarts Hermes, so
 * the page asks first.
 */
import { field, str } from '@/gateway/json'
import { type MessagingCall, reason } from '@/model/messaging/messagingApps'
import { appliedRestart, firstLine, type MessagingRestart } from '@/model/messaging/messagingPlatform'
import { Observable } from '@/model/observable'

export type SetupPlatform = 'telegram' | 'whatsapp'

/** Which number Hermes answers on WhatsApp: a number of its own (people message that number), or yours (you message yourself). */
export type WhatsAppNumber = 'bot' | 'self-chat'

export type SetupStep =
  | { kind: 'starting' }
  /** Open `link` in Telegram, or scan `code` in WhatsApp. */
  | { kind: 'waiting'; code: string; link: string | null }
  /** The bot was made, or the phone linked. `ownerId` is the Telegram user who made it. */
  | { kind: 'linked'; name: string | null; ownerId: string | null }
  | { kind: 'connecting' }
  | { kind: 'done'; outcome: MessagingRestart }
  | { kind: 'failed'; message: string }

export class MessagingSetup extends Observable {
  step: SetupStep = { kind: 'starting' }
  private pairingId: string | null = null
  private polling: ReturnType<typeof setTimeout> | null = null
  /** Goes up each time polling starts or stops, so an answer from before is dropped. */
  private generation = 0

  constructor(
    readonly platform: SetupPlatform,
    readonly number: WhatsAppNumber,
    private readonly call: MessagingCall,
    private readonly finished: () => Promise<void> = async () => undefined,
    private readonly pollInterval = 2_000
  ) {
    super()
  }

  private get base(): string {
    return `/api/messaging/${this.platform}/onboarding`
  }

  private set(step: SetupStep) {
    this.step = step
    this.changed()
  }

  /** Asks Hermes for a link or code, then watches for the other side. */
  async start() {
    this.stopPolling()
    this.set({ kind: 'starting' })
    try {
      // WhatsApp's first setup fetches its bridge on the gateway, which can take minutes.
      const reply = await this.call('POST', `${this.base}/start`, this.platform === 'telegram' ? {} : { mode: this.number }, this.platform === 'telegram' ? 60_000 : 300_000)
      const id = str(field(reply, 'pairing_id'))
      if (!id) throw new Error('Hermes answered something Usual Bot can’t read.')
      this.pairingId = id
      if (this.read(reply)) this.poll()
    } catch (error) {
      this.set({ kind: 'failed', message: reason(error) })
    }
  }

  /** Saves the setup, and Hermes restarts. Telegram takes the user IDs that may message the bot. */
  async connect(allowedUserIds: string[] = []) {
    const id = this.pairingId
    if (this.step.kind !== 'linked' || !id) return
    this.set({ kind: 'connecting' })
    try {
      const body = this.platform === 'telegram' ? { allowed_user_ids: allowedUserIds } : { mode: this.number }
      const reply = await this.call('POST', `${this.base}/${encodeURIComponent(id)}/apply`, body, 120_000)
      this.pairingId = null
      this.set({ kind: 'done', outcome: appliedRestart(reply) })
      await this.finished()
    } catch (error) {
      this.set({ kind: 'failed', message: reason(error) })
    }
  }

  /** Stops watching and tells Hermes to drop the setup, unless it's done or being saved. */
  cancel() {
    this.stopPolling()
    const id = this.pairingId
    if (!id || this.step.kind === 'connecting') return
    this.pairingId = null
    void this.call('DELETE', `${this.base}/${encodeURIComponent(id)}`, undefined, 30_000).catch(() => undefined)
  }

  private poll() {
    this.stopPolling()
    const generation = this.generation
    const tick = async () => {
      const id = this.pairingId
      if (generation !== this.generation || !id) return
      try {
        const reply = await this.call('GET', `${this.base}/${encodeURIComponent(id)}`, undefined, 30_000)
        if (generation !== this.generation) return
        if (this.read(reply)) this.polling = setTimeout(() => void tick(), this.pollInterval)
      } catch (error) {
        if (generation !== this.generation) return
        this.set({ kind: 'failed', message: reason(error) })
      }
    }
    this.polling = setTimeout(() => void tick(), this.pollInterval)
  }

  private stopPolling() {
    this.generation += 1
    if (this.polling) clearTimeout(this.polling)
    this.polling = null
  }

  /** Shows what Hermes said. Returns whether to keep watching. */
  private read(reply: unknown): boolean {
    const status = str(field(reply, 'status')) ?? ''
    if (this.platform === 'telegram') {
      if (status === 'ready') {
        const username = str(field(reply, 'bot_username'))
        this.set({ kind: 'linked', name: username ? `@${username}` : null, ownerId: str(field(reply, 'owner_user_id')) ?? null })
        return false
      }
      // The start reply has no status: it's the link to open.
      if (this.step.kind === 'waiting' && status === 'waiting') return true
      const link = str(field(reply, 'deep_link'))
      if (!link) return status === 'waiting'
      this.set({ kind: 'waiting', code: str(field(reply, 'qr_payload')) ?? link, link })
      return true
    }
    if (status === 'connected') {
      this.set({ kind: 'linked', name: str(field(reply, 'account_name')) ?? str(field(reply, 'account_phone')) ?? null, ownerId: null })
      return false
    }
    if (status === 'error' || status === 'cancelled' || status === 'expired') {
      this.set({ kind: 'failed', message: firstLine(str(field(reply, 'error'))) ?? 'WhatsApp didn’t link. Start again.' })
      return false
    }
    const code = str(field(reply, 'qr_payload'))
    if (code) this.set({ kind: 'waiting', code, link: null })
    return true
  }
}

/** Telegram user IDs, as typed: numbers, split at commas or spaces. */
export function telegramIds(typed: string): string[] {
  return typed.split(/[\s,]+/).filter((part) => /^\d+$/.test(part))
}
