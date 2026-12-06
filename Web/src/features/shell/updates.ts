/**
 * Port of HermesKit/Updates/AppUpdate.swift and UsualUI/Contacts/UpdateBanner.swift's words, for
 * the web: the server says when a newer image is out (`AppInfo.update`, which official images ask
 * bot.usual.dev about every six hours), and this page notices when the server it talks to was
 * updated under it. A page never reloads by itself: a half-written message would go with it.
 */
import type { AppInfo, BuildInfo, UpdateInfo } from '@shared/api'
import { api } from '@/api'
import { local } from '@/lib/storage'
import { Observable } from '@/model/observable'

/** Where "How to update" goes: the web guide's Updates section. */
export const updateGuideURL = 'https://github.com/usual-labs/usual-bot/blob/main/docs/guides/web.md#updates'

/** How often the page asks the server again, besides each time it's focused. */
export const checkIntervalMs = 30 * 60 * 1000
/** Focusing the page asks at most this often. */
export const focusCheckMs = 60 * 1000

const laterKey = 'updateLaterBuild'

/** Compares dotted versions: negative when `a` is older. */
export function compareVersions(a: string, b: string): number {
  const parts = (version: string) => version.split('.').map((part) => Number.parseInt(part, 10) || 0)
  const left = parts(a)
  const right = parts(b)
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

/**
 * Whether the server now runs a newer build than the one this page came with: a later build
 * number, another commit, or (for builds without either, `0` and `local`) a later version than the
 * page's own `__APP_VERSION__`.
 */
export function isNewerBuild(served: BuildInfo, current: BuildInfo, pageVersion: string): boolean {
  if (current.build > 0 && current.build > served.build) return true
  if (current.commit !== served.commit && current.commit !== 'local' && served.commit !== 'local') return true
  return compareVersions(current.version, pageVersion) > 0 || compareVersions(current.version, served.version) > 0
}

/** The update to offer, unless you said Later to that build. */
export function updateToOffer(update: UpdateInfo | undefined, laterBuild: number | null): UpdateInfo | null {
  if (!update || update.build <= 0) return null
  return laterBuild !== null && laterBuild >= update.build ? null : update
}

/** The banner's title, as UpdateBanner.swift words it. */
export function updateTitle(update: UpdateInfo, running: string): string {
  if (!update.version) return 'A new Usual Bot is out.'
  if (update.version === running) return `A newer build of Usual Bot ${update.version} is out.`
  return `Usual Bot ${update.version} is out.`
}

/** What the page knows about updates: an image to update to, and whether this tab is older than the server. */
export class UpdateWatch extends Observable {
  /** The build the server ran when this page loaded. */
  readonly served: BuildInfo
  /** The newest answer from `/api/app`. */
  latest: AppInfo
  /** This tab is older than the server it talks to: offer Reload. */
  isStale = false
  private laterBuild: number | null
  private lastCheck = 0
  private timer: ReturnType<typeof setInterval> | null = null
  private readonly onFocus = () => {
    if (document.visibilityState === 'visible' && Date.now() - this.lastCheck >= focusCheckMs) void this.check()
  }

  constructor(
    info: AppInfo,
    private readonly pageVersion = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : info.build.version,
    private readonly read: () => Promise<AppInfo> = api.app
  ) {
    super()
    this.served = info.build
    this.latest = info
    const stored = Number(local.get(laterKey))
    this.laterBuild = Number.isFinite(stored) && stored > 0 ? stored : null
    this.isStale = isNewerBuild(this.served, info.build, pageVersion)
  }

  /** The update the banner offers, or `null`. */
  get update(): UpdateInfo | null {
    return updateToOffer(this.latest.update, this.laterBuild)
  }

  /** Later: hides the banner until a build newer than this one. */
  putOff() {
    const build = this.latest.update?.build
    if (!build) return
    this.laterBuild = build
    local.set(laterKey, String(build))
    this.changed()
  }

  start() {
    if (this.timer) return
    this.timer = setInterval(() => void this.check(), checkIntervalMs)
    window.addEventListener('focus', this.onFocus)
    document.addEventListener('visibilitychange', this.onFocus)
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    window.removeEventListener('focus', this.onFocus)
    document.removeEventListener('visibilitychange', this.onFocus)
  }

  async check() {
    this.lastCheck = Date.now()
    let info: AppInfo
    try {
      info = await this.read()
    } catch {
      // The server is down or the network is: the next focus or interval asks again.
      return
    }
    const stale = this.isStale || isNewerBuild(this.served, info.build, this.pageVersion)
    const changed = stale !== this.isStale || JSON.stringify(info.update) !== JSON.stringify(this.latest.update)
    this.latest = info
    this.isStale = stale
    if (changed) this.changed()
  }
}
