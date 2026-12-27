/**
 * Port of HermesKit/Chat/TrackedLink.swift: a GitHub pull request or Linear issue a reply links to,
 * which the gateway can look up with the Bot's own GitHub or Linear access (Hermes 1.0's
 * `GET /api/git/github-pr` and `GET /api/linear/issue`). The shapes are the ones Hermes's own
 * desktop app recognises (`apps/desktop/src/lib/github-pr-links.ts`, `linear-issue-links.ts`), so
 * the gateway never answers 400 to one this accepts.
 */
import { field, str } from '@/gateway/json'

export type TrackedLink =
  /** `https://github.com/<owner>/<repo>/pull/<n>[/files…][#…]` */
  | { kind: 'pullRequest'; owner: string; repo: string; number: number }
  /** `https://linear.app/<workspace>/issue/<TEAM-123>[/<slug>][#…]`, workspace lowercased and identifier uppercased. */
  | { kind: 'linearIssue'; workspace: string; identifier: string }

const isASCIIAlphanumeric = (text: string) => /^[A-Za-z0-9]*$/.test(text)

// GitHub's own rules: 1–39 letters, digits and single inner hyphens.
function isOwner(text: string): boolean {
  return text.length >= 1 && text.length <= 39 && !text.startsWith('-') && !text.endsWith('-') && !text.includes('--') && /^[A-Za-z0-9-]+$/.test(text)
}

function isRepo(text: string): boolean {
  return text.length >= 1 && text.length <= 100 && text !== '.' && text !== '..' && /^[A-Za-z0-9._-]+$/.test(text)
}

/** 1 to 2³¹−1, without a leading zero. */
function pullNumber(text: string): number | null {
  if (!/^[1-9][0-9]{0,9}$/.test(text)) return null
  const value = Number(text)
  return value <= 2 ** 31 - 1 ? value : null
}

function isWorkspace(text: string): boolean {
  return text.length >= 1 && text.length <= 64 && isASCIIAlphanumeric(text[0]) && /^[A-Za-z0-9_-]+$/.test(text)
}

/** A team key (a letter, then up to 9 letters or digits), a hyphen, and a number. */
function isIdentifier(text: string): boolean {
  return /^[A-Za-z][A-Za-z0-9]{0,9}-[1-9][0-9]{0,9}$/.test(text)
}

/** The pull request or issue at `address`, or `null` for any other page. */
export function trackedLink(address: string): TrackedLink | null {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return null
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.port) return null
  const parts = url.pathname.split('/').filter((part) => part !== '')
  switch (url.hostname.toLowerCase()) {
    case 'github.com':
    case 'www.github.com': {
      const number = parts.length >= 4 && parts[2] === 'pull' && isOwner(parts[0]) && isRepo(parts[1]) ? pullNumber(parts[3]) : null
      return number === null ? null : { kind: 'pullRequest', owner: parts[0], repo: parts[1], number }
    }
    case 'linear.app':
    case 'www.linear.app':
      if (parts.length < 3 || parts.length > 4 || parts[1] !== 'issue' || !isWorkspace(parts[0]) || !isIdentifier(parts[2])) return null
      return { kind: 'linearIssue', workspace: parts[0].toLowerCase(), identifier: parts[2].toUpperCase() }
    default:
      return null
  }
}

/** What the chip says: "PR #123" or "ENG-42". */
export function trackedLabel(link: TrackedLink): string {
  return link.kind === 'pullRequest' ? `PR #${link.number}` : link.identifier
}

/** The same pull request or issue whatever case its address was written in. */
export function trackedKey(link: TrackedLink): string {
  return link.kind === 'pullRequest' ? `gh:${link.owner.toLowerCase()}/${link.repo.toLowerCase()}#${link.number}` : `linear:${link.workspace}/${link.identifier}`
}

/** The gateway route that looks it up, as `profile` sees it. */
export function trackedPath(link: TrackedLink, profile: string): string {
  const query = (pairs: [string, string][]) => pairs.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&')
  return link.kind === 'pullRequest'
    ? `/api/git/github-pr?${query([['owner', link.owner], ['repo', link.repo], ['number', String(link.number)], ['profile', profile]])}`
    : `/api/linear/issue?${query([['workspace', link.workspace], ['identifier', link.identifier], ['profile', profile]])}`
}

export type TrackedState =
  // A pull request's.
  | 'open'
  | 'draft'
  | 'merged'
  | 'closed'
  // A Linear issue's kind of state; its team names the state itself (`name`).
  | 'triage'
  | 'backlog'
  | 'unstarted'
  | 'started'
  | 'completed'
  | 'canceled'

const pullStates: readonly TrackedState[] = ['open', 'draft', 'merged', 'closed']
const issueStates: readonly TrackedState[] = ['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled']

/** What the gateway says a linked pull request or issue is now. */
export interface TrackedLinkStatus {
  state: TrackedState
  /** What to call the state: Linear's own name for it ("In Review"), or the pull request's state. */
  name: string
  title: string
}

const stateNames: Record<TrackedState, string> = {
  open: 'Open',
  draft: 'Draft',
  merged: 'Merged',
  closed: 'Closed',
  triage: 'Triage',
  backlog: 'Backlog',
  unstarted: 'To do',
  started: 'In progress',
  completed: 'Done',
  canceled: 'Canceled'
}

/** The gateway's answer for `link`, or `null` for one that doesn't say a known state. */
export function readTrackedStatus(json: unknown, link: TrackedLink): TrackedLinkStatus | null {
  const title = str(field(json, 'title'))?.trim() ?? ''
  if (link.kind === 'pullRequest') {
    const state = str(field(json, 'state')) as TrackedState | undefined
    if (state === undefined || !pullStates.includes(state)) return null
    return { state, name: stateNames[state], title }
  }
  // The gateway sends `unstarted` for a kind it doesn't know.
  const state = (str(field(json, 'stateType')) ?? 'unstarted') as TrackedState
  if (!issueStates.includes(state)) return null
  const name = str(field(json, 'stateName'))?.trim() ?? ''
  return { state, name: name === '' ? stateNames[state] : name, title }
}

/** "Pull request 128, Merged: Add hybrid search to the docs" */
export function spokenTracked(link: TrackedLink, status: TrackedLinkStatus | null): string {
  const name = link.kind === 'pullRequest' ? `Pull request ${link.number}` : link.identifier
  if (!status) return name
  return status.title === '' ? `${name}, ${status.name}` : `${name}, ${status.name}: ${status.title}`
}

/** The demo's links (Forge's reply): a merged and an open pull request, a GitHub issue, and web pages. The Linear issue is for tests. */
export const demoTrackedLinks = {
  pullRequest: 'https://github.com/usual-demo/docs-site/pull/128',
  openPullRequest: 'https://github.com/usual-demo/docs-site/pull/131',
  /** A GitHub issue, whose state no route tells. */
  githubIssue: 'https://github.com/usual-demo/docs-site/issues/254',
  page: 'https://docs.example.com/write',
  longPage: 'https://search-metrics.example.com/reports/weekly/latency',
  dashboard: 'https://grafana.example.com/d/8f3a2c/search?from=now-7d',
  issue: 'https://linear.app/usual-demo/issue/DOC-42/rank-exact-titles-first'
}

export function demoTrackedStatus(link: TrackedLink): TrackedLinkStatus | null {
  if (link.kind === 'pullRequest' && link.repo === 'docs-site' && link.number === 128) return { state: 'merged', name: 'Merged', title: 'Build the docs index every night' }
  if (link.kind === 'pullRequest' && link.repo === 'docs-site' && link.number === 131) return { state: 'open', name: 'Open', title: 'Backfill the search index in batches' }
  if (link.kind === 'linearIssue' && link.workspace === 'usual-demo' && link.identifier === 'DOC-42') return { state: 'started', name: 'In Progress', title: 'Rank exact title matches first' }
  return null
}
