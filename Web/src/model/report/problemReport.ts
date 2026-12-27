/**
 * Port of HermesKit/Diagnostics/ProblemReport.swift and Stores/AppModel+Report.swift: what a
 * problem report carries besides the user's own words. The page, the browser, the gateway in
 * general terms, the connection and the last few minutes of the page's trace, with everything
 * private left out (`reportRedaction.ts`). The form shows all of it, and nothing goes until the
 * user sends it themselves: Copy, Save (a download) and a GitHub issue. There's no upload.
 *
 * A screenshot is Usual Bot Desktop's alone (features/report): a page can't picture itself.
 */
import type { DesktopAbout } from '@shared/desktop'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { otherPages } from '@/model/gateway/otherPages'
import { parseGatewayStatus } from '@/model/gatewayStatus'
import { deviceNameFrom, isStandalone } from '@/model/notifications/platform'
import { UsualPlugin } from '@/model/plugin'
import { connectionCode, type ErrorCode } from '@/model/report/errorCode'
import { addressKind, isDotted, keptMethods, traceLine } from '@/model/report/reportRedaction'
import { recentTrace, type TraceLine } from '@/model/report/trace'
import { isDesktop } from '@/lib/desktop'

export interface ReportSection {
  title: string
  lines: string[]
  /** The trace's lines, which the text puts in a code block. */
  isEvents?: boolean
}

export interface ProblemReport {
  /** "Usual Bot for the web 0.7.0 (202612060217)". */
  app: string
  /** "Chrome on Mac, in a tab, wide layout": a kind of browser, not this one. */
  browser: string
  /** Usual Bot Desktop's macOS and Mac: "macOS 27.3", "Mac15,6". */
  system?: string[]
  /** The gateway in general terms; `null` when not signed in. */
  gateway: string[] | null
  connection: string
  errorCode: ErrorCode | null
  /** Trace lines already redacted, each with how long before the report it came. */
  events: string[]
  /** How far back `events` go. */
  minutes: number
}

/** Where the repository takes issues. */
export const issuesURL = 'https://github.com/usual-labs/usual-bot/issues/new'
/** Browsers and GitHub turn away longer links. */
const issueURLLimit = 7000

/** Everything included, in the order the text has it. */
export function reportSections(report: ProblemReport): ReportSection[] {
  const sections: ReportSection[] = []
  if (report.errorCode) sections.push({ title: 'Error', lines: [report.errorCode] })
  sections.push({ title: 'App', lines: [report.app, report.browser, ...(report.system ?? [])] })
  if (report.gateway) sections.push({ title: 'Gateway', lines: report.gateway })
  sections.push({ title: 'Connection', lines: [report.connection] })
  sections.push({
    title: `Last ${report.minutes} minutes of events`,
    lines: report.events.length ? report.events : ['None'],
    isEvents: report.events.length > 0
  })
  return sections
}

/** The whole report as plain text, Markdown enough for a GitHub issue. `dropped` leaves out that many of the oldest events, to fit a link. */
export function reportText(report: ProblemReport, whatHappened: string, dropped = 0): string {
  const words = whatHappened.trim()
  const parts = ['## What happened', words || '(Not written)']
  for (const section of reportSections(report)) {
    parts.push('', `## ${section.title}`)
    if (section.isEvents) {
      if (dropped > 0) parts.push(`(${dropped} earlier events left out to fit a link.)`)
      parts.push('```\n' + report.events.slice(dropped).join('\n') + '\n```')
    } else {
      parts.push(section.lines.join('\n'))
    }
  }
  return parts.join('\n')
}

/** RFC 3986's unreserved characters stay; everything else is percent-encoded, `+` too, which GitHub reads as a space. */
function encoded(text: string): string {
  return encodeURIComponent(text).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
}

function issueURL(title: string, body: string): string | null {
  const url = `${issuesURL}?title=${encoded(title)}&body=${encoded(body)}`
  return url.length <= issueURLLimit ? url : null
}

/**
 * The report as a new GitHub issue, dropping the oldest events, then all of them, to fit a link.
 * Too long even so (the user's own words), an issue that asks for it pasted: the caller copies it.
 */
export function reportIssue(report: ProblemReport, whatHappened: string): { url: string; carriesReport: boolean } {
  const title = report.errorCode ? `Problem report: ${report.errorCode}` : 'Problem report'
  const drops: number[] = []
  for (let dropped = 0; dropped < report.events.length; dropped += 10) drops.push(dropped)
  drops.push(report.events.length)
  for (const dropped of drops) {
    const url = issueURL(title, reportText(report, whatHappened, dropped))
    if (url) return { url, carriesReport: true }
  }
  const paste = 'The report was too long for a link. Usual Bot copied it: paste it here, and read it before you submit.'
  return { url: issueURL(title, paste) ?? issuesURL, carriesReport: false }
}

/** The lines a report keeps, newest last, each led by how long before `now` it came. */
export function reportEvents(lines: TraceLine[], now: number): string[] {
  return lines.flatMap((line) => {
    const text = traceLine(line.text)
    if (text === null) return []
    const seconds = Math.max(0, Math.round((now - line.at) / 1000))
    const pad = (value: number) => String(value).padStart(2, '0')
    return [`-${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)} ${text}`]
  })
}

/** "0.23.6" from what the gateway says, numbers only; anything else isn't shown. */
function versionNumbers(version: string | null | undefined): string | null {
  return /^v?(\d+(?:\.\d+){0,3})/.exec(version?.trim() ?? '')?.[1] ?? null
}

/** The browser in general terms. */
function browserLine(): string {
  if (typeof navigator === 'undefined') return 'A browser'
  const isNarrow = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 699.98px)').matches
  // A chat's own window is laid out as the wide page at any width.
  const layout = otherPages.isOwn ? 'a chat’s own window' : isNarrow ? 'phone layout' : 'wide layout'
  if (isDesktop) return `Usual Bot Desktop, ${layout}`
  const kind = deviceNameFrom(navigator.userAgent, navigator.maxTouchPoints)
  const where = isStandalone() ? 'installed as an app' : 'in a tab'
  return `${kind}, ${where}, ${layout}`
}

/** The gateway in general terms: what kind of address, its Hermes, its protocol and the optional calls this connection knows it takes. Nothing that names it. */
function gatewayLines(gateway: GatewayModel, version: string | null): string[] {
  const lines = [`Address: ${addressKind(gateway.summary.address)}`]
  const numbers = versionNumbers(version)
  lines.push(numbers ? `Hermes ${numbers}` : 'Hermes version not known')
  if (gateway.isDemo || gateway.link?.isOnline) lines.push('Connected through the Webapp')
  const calls: string[] = []
  if (gateway.isDemo || gateway.link?.reportsActivity) calls.push('client.activity')
  if (gateway.isDemo) calls.push('groups.context', 'groups.continue')
  const kept = calls.filter((call) => isDotted(call, keptMethods))
  lines.push(kept.length ? `Optional calls: ${kept.join(', ')}` : 'Optional calls: none known on this connection')
  const plugin = gateway.plugin
  if (gateway.isDemo) lines.push(`usual-bot plugin ${UsualPlugin.version}`)
  else if (plugin.phase === 'ready') lines.push(`usual-bot plugin ${versionNumbers(plugin.pluginVersion) ?? 'of an unknown version'}`)
  else if (plugin.phase === 'notInstalled') lines.push('No usual-bot plugin')
  return lines
}

/** The connection in a line, with the last drop's code: the link's own words can name the gateway, so they stay out. */
function connectionLine(gateway: GatewayModel | null, now: number): string {
  if (!gateway) return 'Not signed in'
  if (gateway.isDemo) return 'Online'
  const link = gateway.link
  if (!link) return 'Not signed in'
  if (link.status === 'signedOut') return 'Not signed in (UB-CONN-SIGNIN)'
  const code = link.isOnline ? '' : ` (${connectionCode(link.lastClose ?? null, link.hasNetwork)})`
  let state: string
  if (!link.hasNetwork) state = 'This device has no network'
  else if (link.isOnline) state = 'Online'
  else if (link.status === 'connecting') state = 'Connecting'
  else {
    const minutes = link.offlineSince === null ? 0 : Math.max(0, Math.floor((now - link.offlineSince) / 60_000))
    state = minutes < 1 ? 'Offline for under a minute' : `Offline for ${minutes} min`
  }
  return state + code
}

/** Made-up trace lines for the demo's report, with the chat tags, turn IDs and words a real one could carry, so the form shows them taken out. */
export function demoTrace(now: number): TraceLine[] {
  const lines: Array<[number, string]> = [
    [262, 'launch.start version=1.4 build=99'],
    [260, 'connect.socket ms=84'],
    [259, 'connect ms=212 attempt=0 ok'],
    [205, 'turn.submit chat=fdee430d id=7f3a91 bytes=412'],
    [204, 'turn.accepted chat=fdee430d id=7f3a91 ms=96 ok'],
    [190, 'turn.first_text chat=fdee430d origin=here ms=1405'],
    [151, 'rpc ms=2210 method=session.history waiting=0 ok'],
    [121, 'link.dropped attempt=0 reason=timedOut retry_ms=300'],
    [120, 'link.dropped attempt=1 reason=Can’t reach 100.101.102.103 for Ada'],
    [118, 'link.online attempt=1 offline_ms=1820 dialect=canonical'],
    [32, 'upload kind=image bytes=482113 sent_bytes=642817 ms=1302']
  ]
  return lines.map(([seconds, text]) => ({ at: now - seconds * 1000, text }))
}

/**
 * What a report says about this page, browser, gateway and connection now, and the last `minutes`
 * of the trace, private details removed. `version` is the gateway's Hermes, once
 * `reportedHermesVersion` has read it. `place` is what the iPhone says it runs in instead.
 */
export function problemReport(app: AppModel, code: ErrorCode | null, options: { version?: string | null; minutes?: number; now?: number; about?: DesktopAbout | null; place?: Pick<ProblemReport, 'app' | 'browser'> } = {}): ProblemReport {
  const now = options.now ?? Date.now()
  const minutes = options.minutes ?? 5
  const build = app.info.build
  const gateway = app.showsConnect ? null : app.active
  const { about } = options
  return {
    ...(options.place ?? {
      app: `Usual Bot for the web ${build.build > 0 ? `${build.version} (${build.build})` : `${build.version} (built locally)`}`,
      browser: about ? browserLine().replace('Desktop', `Desktop ${about.version} (Electron ${about.electron})`) : browserLine()
    }),
    ...(about && { system: [about.system, about.device] }),
    gateway: gateway ? gatewayLines(gateway, gateway.isDemo ? '0.23.6' : (options.version ?? gateway.details?.version ?? null)) : null,
    connection: connectionLine(gateway, now),
    errorCode: code,
    events: reportEvents(app.isDemo ? demoTrace(now) : recentTrace(minutes * 60_000, now), now),
    minutes
  }
}

/** The gateway's Hermes version from its public status, for a report the details haven't read it for. Gives up after 4 s: a slow gateway is often why there's a report. */
export async function reportedHermesVersion(app: AppModel): Promise<string | null> {
  const gateway = app.active
  if (!gateway || gateway.isDemo) return null
  if (gateway.details?.version) return gateway.details.version
  const http = gateway.http
  if (!http || !gateway.link?.isOnline) return null
  const read = http<unknown>('/api/status').then((body) => parseGatewayStatus(body).version ?? null, () => null)
  const limit = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000))
  return Promise.race([read, limit])
}
