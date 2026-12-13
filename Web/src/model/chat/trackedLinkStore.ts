/**
 * Port of HermesKit/Chat/TrackedLinkStore.swift: the live state of the pull requests and issues
 * replies link to, asked of the gateway only when a chip shows (never in the background), with the
 * Bot's own GitHub or Linear access, so the page holds no tokens. Answers are kept a few minutes per
 * gateway and Bot. A gateway without the routes (before Hermes 1.0) isn't asked again until it's
 * signed out of.
 */
import { ApiFailure } from '@/api'
import { type GatewayHTTP, gatewayHTTP } from '@/gateway/http'
import { isObject } from '@/gateway/json'
import { readTrackedStatus, type TrackedLink, type TrackedLinkStatus, trackedKey, trackedPath } from '@/model/chat/trackedLink'
import { isMissingRoute } from '@/model/usage/UsageOverview'

/** As the gateway's own cache keeps an open pull request's state. */
export const freshFor = 5 * 60_000
export const failedFor = 2 * 60_000
/** Enough for a long chat's links without growing for ever. */
const limit = 200

export class TrackedLinkStore {
  /** By gateway, Bot and link. A `null` status is a lookup that failed, kept so a chip scrolling back doesn't ask again at once. */
  private answers = new Map<string, { status: TrackedLinkStatus | null; at: number }>()
  private loading = new Map<string, Promise<TrackedLinkStatus | null>>()
  /** Gateways that answered that they have no such route. */
  private unsupported = new Set<string>()

  constructor(
    private readonly http: (gatewayId: string) => GatewayHTTP = gatewayHTTP,
    private readonly now: () => number = Date.now
  ) {}

  /** What `link` is now, as `profile`'s Bot sees it; `null` when it can't be told, and the link shows as other links. */
  async status(link: TrackedLink, gatewayId: string, profile: string): Promise<TrackedLinkStatus | null> {
    if (this.unsupported.has(gatewayId)) return null
    const key = [gatewayId, profile, trackedKey(link)].join('\u0000')
    const entry = this.answers.get(key)
    if (entry && this.now() - entry.at < (entry.status === null ? failedFor : freshFor)) return entry.status
    const running = this.loading.get(key)
    if (running) return running
    const task = (async () => {
      try {
        const json = await this.http(gatewayId)<unknown>(trackedPath(link, profile))
        // A page instead of JSON is a gateway that serves its web app for unknown paths.
        if (!isObject(json)) {
          this.unsupported.add(gatewayId)
          return null
        }
        const status = readTrackedStatus(json, link)
        this.keep(key, status)
        return status
      } catch (error) {
        // Offline, or our server couldn't reach the gateway: ask again when the chip next shows.
        if (error instanceof ApiFailure && (error.status === 0 || error.code === 'offline' || error.code === 'unreachable' || error.code === 'sign_in_required')) return null
        if (isMissingRoute(error)) this.unsupported.add(gatewayId)
        else this.keep(key, null)
        return null
      } finally {
        this.loading.delete(key)
      }
    })()
    this.loading.set(key, task)
    return task
  }

  /** `link`'s answer while it's still fresh, so its chip draws at once. */
  kept(link: TrackedLink, gatewayId: string, profile: string): TrackedLinkStatus | null {
    const entry = this.answers.get([gatewayId, profile, trackedKey(link)].join('\u0000'))
    return entry && this.now() - entry.at < freshFor ? entry.status : null
  }

  private keep(key: string, status: TrackedLinkStatus | null) {
    if (this.answers.size >= limit) {
      const now = this.now()
      for (const [old, entry] of this.answers) if (now - entry.at >= freshFor) this.answers.delete(old)
      if (this.answers.size >= limit) this.answers.clear()
    }
    this.answers.set(key, { status, at: this.now() })
  }

  /** Signing out forgets a gateway's answers, and whether it has the routes, as it may be updated before the next sign-in. */
  forget(gatewayId: string) {
    for (const key of this.answers.keys()) if (key.startsWith(`${gatewayId}\u0000`)) this.answers.delete(key)
    this.unsupported.delete(gatewayId)
  }
}

export const trackedLinks = new TrackedLinkStore()
