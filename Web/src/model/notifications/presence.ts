/**
 * Tells the gateway's plugin which chat you're reading in this app, so no device hears about it, and
 * whether you're using this app, so it hears first and your others a little later (`PUT /presence`).
 *
 * The plugin forgets both after 15 seconds, so this repeats every few seconds while either holds,
 * and says "none" once when both stop, when you leave the gateway, and as the page goes away
 * (`pagehide`, with a `keepalive` request: `sendBeacon` can't send a PUT).
 *
 * The gateway model also reports `client.activity` to Hermes itself (model/gateway/routing.ts). The
 * two don't overlap: Hermes's core reads `client.activity` for its own notifications and other
 * plugins, and the usual-bot plugin reads only this route, so both are sent, from the same inputs
 * (the chat on screen, the tab in front, input in the last minute).
 */

/** You've left this app alone this long, though its tab is in front (`UserIdle.after`). */
export const awayAfterSeconds = 60
/** Longer still: you aren't reading the chat on screen either. You may send a message, sit back and watch the reply come in without touching anything. */
export const awayFromReadingSeconds = 120
/** How often presence repeats while it holds: well inside the plugin's 15 seconds. */
export const presenceIntervalMs = 5_000

/**
 * What this app shows that an older one can't. The plugin offers it to a Bot only where you'd see it: it's every
 * device's, and one of them can have a newer app than the others.
 */
export const shownHere = ['artifacts']

export interface PresenceBody {
  device: string
  chat: string | null
  active: boolean
  shows: string[]
  names?: Record<string, string>
}

/** What the page knows right now. */
export interface PresenceInputs {
  /** The chat or room on screen (`GatewayModel.visibleContactId`). */
  visible: string | null
  /** The tab is in front: shown and focused (`GatewayModel.isFocused`). */
  focused: boolean
  /** Seconds since your last input in this page (`idleSeconds`). */
  idleSeconds: number
  /** You're at this Mac, if in another app: it tells you itself, so the gateway has your iPhone wait. */
  atMac: boolean
  /** How notifications title each chat: Bots by profile and rooms as `room:<id>`. */
  names: Record<string, string>
}

export interface PresenceSender {
  /** Sends one report; `keepalive` for the page going away. Throws when the gateway didn't take it. */
  send(body: PresenceBody, keepalive: boolean): Promise<void>
}

/**
 * What a report says for these inputs: the chat only while the tab's in front and you may be reading
 * it, active only while it's used, or the Mac it's on. A chat you're reading keeps this app in use, or the plugin
 * would let its pushes through.
 */
export function presenceOf(inputs: Pick<PresenceInputs, 'visible' | 'focused' | 'idleSeconds' | 'atMac'>): { chat: string | null; active: boolean } {
  const reading = inputs.focused && inputs.visible !== null && inputs.idleSeconds <= awayFromReadingSeconds
  return { chat: reading ? inputs.visible : null, active: reading || inputs.atMac || (inputs.focused && inputs.idleSeconds < awayAfterSeconds) }
}

export class PresenceReporter {
  /** The chat last reported; `undefined` before any report. */
  private reportedChat: string | null | undefined = undefined
  private reportedActive: boolean | undefined = undefined
  private lastNames: string | null = null
  private reporting = false
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly device: () => string | null,
    private readonly inputs: () => PresenceInputs,
    private readonly sender: PresenceSender,
    private readonly intervalMs = presenceIntervalMs
  ) {}

  start() {
    if (this.timer) return
    this.timer = setInterval(() => void this.report(), this.intervalMs)
    void this.report()
  }

  /** Stops repeating; says "none" once if the last report said anything (`reportNoneOpen`). */
  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    if (this.reportedChat || this.reportedActive) void this.sendNone(false)
  }

  /** The page is going away: "none", in a request that outlives it. */
  leave() {
    if (this.reportedChat || this.reportedActive) void this.sendNone(true)
  }

  /**
   * Reports when there's something to say: while a chat is on screen or you're using the page,
   * once when that changes, and when the names change.
   */
  async report(): Promise<void> {
    const device = this.device()
    if (!device || this.reporting) return
    const inputs = this.inputs()
    const { chat, active } = presenceOf(inputs)
    const names = JSON.stringify(inputs.names)
    const namesChanged = names !== this.lastNames
    if (!(chat !== null || active || this.reportedChat !== chat || this.reportedActive !== active || namesChanged)) return
    this.reporting = true
    try {
      await this.sender.send({ device, chat, active, shows: shownHere, ...(namesChanged ? { names: inputs.names } : {}) }, false)
      this.lastNames = names
      this.reportedChat = chat
      this.reportedActive = active
    } catch {
      // The next tick tries again; the plugin forgets in 15 s anyway.
    } finally {
      this.reporting = false
    }
  }

  private async sendNone(keepalive: boolean) {
    const device = this.device()
    if (!device) return
    this.reportedChat = null
    this.reportedActive = false
    await this.sender.send({ device, chat: null, active: false, shows: shownHere }, keepalive).catch(() => undefined)
  }
}
