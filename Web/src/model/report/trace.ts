/**
 * Port of HermesKit/Diagnostics/Trace.swift, much smaller: the page's own record of what its link
 * did, kept in memory for a problem report and nowhere else. It goes with the page.
 *
 * Lines are the Mac's shape (`link.dropped attempt=1 reason=UB-CONN-502`), so a report keeps them
 * by the same rules (`reportRedaction.ts`). The web logs only what the link and the page do; the
 * Mac's turn and chat timings aren't here.
 */
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { connectionCode } from '@/model/report/errorCode'

export interface TraceLine {
  at: number
  text: string
}

/** Enough for the minutes a report shows, at the rate the page logs. */
const limit = 400
const lines: TraceLine[] = []

/** Who else hears each line: the trials' log on the device (`model/watch`). Nobody in a browser. */
const listeners = new Set<(text: string, at: number) => void>()

export function onTrace(listener: (text: string, at: number) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function trace(text: string, at = Date.now()) {
  lines.push({ at, text })
  for (const listener of listeners) listener(text, at)
  if (lines.length > limit) lines.splice(0, lines.length - limit)
}

/** The lines from the last `withinMs`, oldest first. */
export function recentTrace(withinMs: number, now = Date.now()): TraceLine[] {
  return lines.filter((line) => now - line.at <= withinMs && line.at <= now)
}

export function clearTrace() {
  lines.length = 0
}

/**
 * Logs the page's start, the gateway it switches to (never which), and each change of its link:
 * online, dropped with its code, and the network going and coming back. Returns the way to stop.
 */
export function traceApp(app: AppModel): () => void {
  const build = app.info.build
  trace(`launch.start version=${build.version} build=${build.build}`)
  let watched: GatewayModel | null = null
  let stopLink: (() => void) | null = null
  let last = { status: '', network: true }
  let attempts = 0

  const watchLink = () => {
    const link = watched?.link
    if (!link) return
    const status = link.status
    if (link.hasNetwork !== last.network) trace(link.hasNetwork ? 'network.back' : 'network.lost')
    if (status !== last.status) {
      if (status === 'online') {
        const offline = link.offlineSince === null ? '' : ` offline_ms=${Math.max(0, Date.now() - link.offlineSince)}`
        trace(`link.online attempt=${attempts}${offline} dialect=canonical`)
        attempts = 0
      } else if (status === 'reconnecting' || status === 'offline') {
        trace(`link.dropped attempt=${attempts++} reason=${connectionCode(link.lastClose ?? null, link.hasNetwork)}`)
      } else if (status === 'signedOut') {
        trace('link.signed_out reason=UB-CONN-SIGNIN')
      }
    }
    last = { status, network: link.hasNetwork }
  }

  const follow = () => {
    if (app.active === watched) return
    stopLink?.()
    stopLink = null
    watched = app.active
    last = { status: '', network: true }
    attempts = 0
    if (!watched?.link) return
    trace(`connect.start kind=${watched.isDemo ? 'demo' : 'gateway'}`)
    stopLink = watched.link.subscribe(watchLink)
    watchLink()
  }

  const stopApp = app.subscribe(follow)
  follow()
  return () => {
    stopApp()
    stopLink?.()
  }
}
