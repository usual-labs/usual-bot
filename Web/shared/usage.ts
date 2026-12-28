/**
 * Share Anonymous Usage, off until you turn it on in Settings: which version of the app you have and
 * which of these features you used, once a day, to our own service (`Services/app-updates`). This
 * file is everything an app can send. The iPhone app and the Mac app's main process both run it; a
 * page can't reach the address, and the self-hosted web client doesn't have it.
 *
 * There's no ID, not even a random one, so nothing says two counts came from the same app. The
 * service only adds up: its totals of versions stay there, and those of features go on to PostHog.
 */

/** Every feature that's counted, with its words for the page that lists them. */
export const features = {
  message: 'Sending a message',
  files: 'Sending pictures and files',
  room: 'Sending a message in a room',
  call: 'Calling a Bot',
  dictation: 'Dictation',
  voice_note: 'Voice notes',
  push_to_talk: 'Push to talk',
  read_aloud: 'Read aloud',
  search: 'Searching messages',
  routine: 'Making or running a routine',
  computer: 'Watching a Bot’s computer',
  browser: 'Watching a Bot’s browser',
  terminal: 'A Bot’s terminal',
  approval: 'Answering what a Bot asks',
  notification: 'Answering from a notification',
  new_bot: 'Making a Bot',
  new_room: 'Making a room',
  share: 'Sharing from another app',
  quick_message: 'Quick Message',
  shortcut: 'Shortcuts',
  phone_access: 'A Bot using something on your iPhone'
} as const

export type Feature = keyof typeof features

const elsewhere: Record<UsageCount['app'], readonly Feature[]> = { iphone: ['terminal', 'quick_message', 'shortcut'], mac: ['phone_access'] }

/** The words of what this app counts, for What's Shared in Settings. */
export const featureWords = (app: UsageCount['app']): string[] => (Object.keys(features) as Feature[]).filter((feature) => !elsewhere[app].includes(feature)).map((feature) => features[feature])

/** What Settings says about it, the same in both apps. */
export const usageWords = {
  title: 'Help Improve Usual Bot',
  label: 'Share anonymous usage',
  note: 'Once a day: which version you have and which features you used, so we know what to make better. Never messages, names or addresses.',
  shared: 'What’s Shared',
  version: 'Which version of the app you have, and whether a new one didn’t start.',
  used: 'Which of these you used that day. Not how often, or when.',
  goes: 'It goes to our own service, which adds it to everyone else’s and keeps only the totals. Feature totals go on to PostHog, an analytics service in the EU.',
  never: 'It has no ID, and your internet address isn’t kept or passed on, so nobody can tell it came from you. Turning it off stops it at once.'
} as const

/** A fork puts its own here, or its people's counts come to us. */
export const countsAddress = 'https://updates.usual.dev/count'

/** What goes, as JSON. Every part is there only when there's something to say. */
export interface UsageCount {
  app: 'iphone' | 'mac'
  /** The version running today, the first time today. */
  version?: string
  /** The one counted earlier today, when it changed since: it's counted once. */
  was?: string
  /** A new version that didn't start. */
  failed?: string
  /** Days that are over, with the features used on each. */
  days?: Array<{ day: string; features: Feature[] }>
}

/** What the app keeps between launches. Nothing at all while it's off. */
interface Kept {
  counted: { day: string; version: string } | null
  failed: string | null
  days: Record<string, Feature[]>
}

/** More days than this wait only when nothing got through: the oldest are let go. */
const mostDays = 7

interface UsageOptions {
  app: UsageCount['app']
  version: string
  /** `null` is off. */
  store: { read(): string | null; write(text: string | null): void }
  /** Whether the service took it. Never rejects. */
  send(count: UsageCount): Promise<boolean>
  now?: () => number
}

export class UsageCounter {
  private readonly options: UsageOptions
  private isSending = false
  private isDemo = false

  // Spelled out: the service runs this file with its types only taken off.
  constructor(options: UsageOptions) {
    this.options = options
  }

  get isOn(): boolean {
    return this.kept !== null
  }

  /** Off forgets what was waiting. What already went has nothing in it to find it by. */
  turn(on: boolean) {
    if (on === this.isOn) return
    this.keep(on ? { counted: null, failed: null, days: {} } : null)
    void this.seen()
  }

  /** Every line of the app's log: which features you use, and whether it's the demo you use them in. */
  hear({ event, fields }: { event: string; fields: Record<string, unknown> }) {
    if (event === 'gateway.in_use') this.isDemo = fields.kind === 'demo'
    if (event !== 'used' || this.isDemo) return
    this.used(String(fields.feature))
    // An app left open for days: using it is what says it's another day.
    void this.seen()
  }

  private used(feature: string) {
    const kept = this.kept
    if (!kept || !Object.hasOwn(features, feature)) return
    const today = kept.days[this.day] ?? []
    if (today.includes(feature as Feature)) return
    this.keep({ ...kept, days: { ...kept.days, [this.day]: [...today, feature as Feature] } })
  }

  /** A new version came and didn't start. Goes with the next count. */
  didNotStart(version: string) {
    const kept = this.kept
    if (kept) this.keep({ ...kept, failed: version })
  }

  /** The app is in use. Sends what's new since the last time: most times that's nothing. */
  async seen() {
    const { app, version } = this.options
    const kept = this.kept
    if (!kept || this.isSending) return
    const { day } = this
    // A day with no feature used counts too: it's what the others are a share of.
    if (!kept.days[day]) this.keep({ ...kept, days: { ...kept.days, [day]: [] } })
    const counted = kept.counted?.day === day ? kept.counted.version : null
    const over = Object.entries(kept.days).filter(([each]) => each < day)
    if (counted === version && kept.failed === null && over.length === 0) return
    const count: UsageCount = {
      app,
      ...(counted !== version && { version }),
      ...(counted !== null && counted !== version && { was: counted }),
      ...(kept.failed !== null && { failed: kept.failed }),
      ...(over.length > 0 && { days: over.slice(-mostDays).map(([each, used]) => ({ day: each, features: used })) })
    }
    this.isSending = true
    const isIn = await this.options.send(count)
    this.isSending = false
    // Read again: it may be off by now, or have a feature more.
    const now = this.kept
    if (!isIn || !now) return
    const sent = new Set(over.map(([each]) => each))
    this.keep({
      counted: { day, version },
      failed: now.failed === kept.failed ? null : now.failed,
      days: Object.fromEntries(Object.entries(now.days).filter(([each]) => !sent.has(each)))
    })
  }

  /** The day in UTC, as the service counts them. */
  private get day(): string {
    return new Date((this.options.now ?? Date.now)()).toISOString().slice(0, 10)
  }

  private get kept(): Kept | null {
    try {
      const kept = JSON.parse(this.options.store.read() ?? 'null') as Partial<Kept> | null
      return kept && { counted: kept.counted ?? null, failed: kept.failed ?? null, days: kept.days ?? {} }
    } catch {
      return null
    }
  }

  private keep(kept: Kept | null) {
    this.options.store.write(kept && JSON.stringify(kept))
  }
}
