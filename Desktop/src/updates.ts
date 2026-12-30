import type { DesktopUpdate } from '../../Web/shared/desktopMac.js'
import { safeWords, stopwatch, watch } from '../../Web/src/model/watch/watch.js'
import type { DesktopSettings } from './settings.js'

/** As much of Electron's `autoUpdater` (Squirrel) as this uses. */
export interface Installer {
  setFeedURL(options: { url: string }): void
  checkForUpdates(): void
  quitAndInstall(): void
  on(event: 'error', listener: (error: Error) => void): unknown
  on(event: 'update-not-available' | 'update-downloaded', listener: () => void): unknown
}

interface Options {
  version: string
  /** Our service's address for the Mac (`Services/updates`), or why there's none. */
  feed: string | { off: 'noFeed' | 'notPackaged' }
  installer: Installer
  settings: { get(): DesktopSettings; set(change: Partial<DesktopSettings>): void }
  tell(update: DesktopUpdate): void
  /** The main window only hides when closed, which would stop the restart. */
  quitting(): void
  ask?: typeof fetch
}

const firstMs = 5_000
const everyMs = 60 * 60_000
/** How long nobody has touched the Mac before an update goes in by itself (Settings › General › Updates). */
export const awayMs = 15 * 60_000

/** What the Mac says about you now, for an update that goes in while you're away. */
export interface Away {
  /** Since the keyboard or pointer was last used, in any app. */
  idleMs: number
  /** One of Usual Bot's windows is in front. */
  inFront: boolean
  /** A call or dictation is on (the page says). */
  busy: boolean
}

/**
 * Keeps this Mac on the version it should have. It asks our service, soon after launch and then every
 * hour, and has Squirrel get what it's told: usually a newer version, and the one before when this one
 * was stopped. Squirrel takes only an app signed with this one's certificate. What it has got goes in
 * when the app quits, or at once when you press Restart.
 *
 * Squirrel is told exactly which file to get, in the mode where the server decides: in its other one
 * (`serverType: 'json'`) it never goes to an older version.
 */
export class Updates {
  state: DesktopUpdate
  private looking: Promise<DesktopUpdate> | null = null
  private settle: ((problem: Error | null) => void) | null = null

  constructor(private readonly options: Options) {
    const { feed, installer } = options
    this.state = typeof feed === 'string' ? { state: 'idle' } : { state: 'off', why: feed.off }
    if (typeof feed !== 'string') return
    installer.on('error', (error) => (this.settle ? this.settle(error) : this.set({ state: 'failed', words: safeWords(error) })))
    installer.on('update-not-available', () => this.settle?.(new Error('The version wasn’t there any more.')))
    installer.on('update-downloaded', () => this.settle?.(null))
  }

  start() {
    if (this.state.state === 'off') return
    setTimeout(() => void this.look(), firstMs)
    setInterval(() => void this.look(), everyMs)
  }

  /** Answers once it knows, and has what it needs. Asking again meanwhile joins the first. */
  look(): Promise<DesktopUpdate> {
    if (this.state.state === 'off') return Promise.resolve(this.state)
    return (this.looking ??= this.run().finally(() => (this.looking = null)))
  }

  /** Betas were turned on or off: what it was asked before that doesn't count any more. */
  async lookAgain(): Promise<DesktopUpdate> {
    await this.looking
    return this.look()
  }

  install() {
    if (this.state.state !== 'ready') return
    watch('update.installing')
    this.options.quitting()
    this.options.installer.quitAndInstall()
  }

  /**
   * Puts a downloaded update in by itself once you've been away a while, unless that's turned off. Never
   * while a call or dictation is on or a window is in front: a call can go on without a key being pressed.
   * The app opens again on the new version, its drafts kept as they always are.
   */
  installWhileAway(away: Away): boolean {
    if (this.state.state !== 'ready' || this.options.settings.get().autoUpdate === false) return false
    if (away.busy || away.inFront || away.idleMs < awayMs) return false
    watch('update.away', { version: this.state.version })
    this.install()
    return true
  }

  private async run(): Promise<DesktopUpdate> {
    const took = stopwatch()
    const ready = this.state.state === 'ready' ? this.state : null
    if (!ready) this.set({ state: 'checking' })
    try {
      const found = await this.ask()
      if (!found) {
        this.set({ state: 'none' }, took())
        // What's waiting to go in was stopped since. This version over again takes its place.
        if (ready) await this.get(this.options.version).catch(() => undefined)
      } else if (found.version !== ready?.version) {
        this.set({ state: 'downloading', version: found.version })
        await this.get(found.version)
        this.set({ state: 'ready', ...found }, took())
      }
    } catch (error) {
      // One that's ready still is.
      if (!ready || this.state.state !== 'ready') this.set({ state: 'failed', words: safeWords(error) }, took())
    }
    return this.state
  }

  /** What this Mac should have instead of what it has. */
  private async ask(): Promise<{ version: string; words: string; isBack: boolean } | null> {
    const { version, settings, ask = fetch } = this.options
    const url = new URL(this.feed)
    url.searchParams.set('version', version)
    if (settings.get().betas) url.searchParams.set('channel', 'beta')
    const today = new Date().toISOString().slice(0, 10)
    const counted = settings.get().counted
    const isCounted = counted?.day === today && counted.version === version
    if (!isCounted) {
      // The first of the day says so, so one Mac is one in that day's total. There's no ID in it.
      url.searchParams.set('count', '1')
      if (counted?.day === today) url.searchParams.set('was', counted.version)
    }
    const answer = await ask(url, { signal: AbortSignal.timeout(20_000) })
    if (!answer.ok) throw new Error(`The update service answered ${answer.status}.`)
    if (!isCounted) settings.set({ counted: { day: today, version } })
    if (answer.status === 204) return null
    const { name, notes } = (await answer.json()) as { name?: unknown; notes?: unknown }
    if (typeof name !== 'string' || !/^\d+\.\d+\.\d+$/.test(name)) throw new Error('The update service’s answer made no sense.')
    return { version: name, words: typeof notes === 'string' ? notes.slice(0, 300) : '', isBack: isOlder(name, version) }
  }

  private get feed(): string {
    return this.options.feed as string
  }

  /** Has Squirrel download it, check who signed it and keep it for when the app quits. */
  private get(version: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.settle = (problem) => (problem ? reject(problem) : resolve())
      this.options.installer.setFeedURL({ url: `${this.feed}/${version}` })
      this.options.installer.checkForUpdates()
    }).finally(() => (this.settle = null))
  }

  private set(update: DesktopUpdate, ms: number | null = null) {
    this.state = update
    watch(`update.${update.state}`, { ms, version: 'version' in update ? update.version : null, back: update.state === 'ready' && update.isBack, words: update.state === 'failed' ? update.words : null })
    this.options.tell(update)
  }
}

function isOlder(a: string, b: string): boolean {
  const [left, right] = [a, b].map((version) => version.split('.').map(Number))
  const at = left.findIndex((part, index) => part !== right[index])
  return at !== -1 && left[at] < right[at]
}
