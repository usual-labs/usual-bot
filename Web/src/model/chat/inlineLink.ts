/**
 * Port of UsualUI/Thread/InlineLinks.swift, and the words of LinkHoverCard+Mac.swift: how a link in a
 * reply's words reads. A small icon for its kind, then a short label ("#128", "DOC-42",
 * "docs.example.com/write"). A pull request's state comes later, from `TrackedLinkStore`, and only
 * colours the icon. Nothing is fetched for a page.
 */
import { type TrackedLink, trackedLabel, type TrackedLinkStatus, trackedLink } from '@/model/chat/trackedLink'

/** `issue`: a GitHub issue. Hermes has no route that looks one up, so its state isn't known. */
export type InlineLinkKind = 'pullRequest' | 'issue' | 'linearIssue' | 'page'

export interface InlineLink {
  kind: InlineLinkKind
  /** What the reply shows after the icon. */
  label: string
  /** What to ask the Bot's Hermes about, if anything. */
  tracked: TrackedLink | null
}

/** Past this many characters a page's label is cut in its middle. */
export const longestLinkLabel = 28

function webAddress(address: string): URL | null {
  try {
    const url = new URL(address)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname !== '' ? url : null
  } catch {
    return null
  }
}

const bareHost = (host: string) => host.toLowerCase().replace(/^www\./, '')
const pathParts = (url: URL) => url.pathname.split('/').filter((part) => part !== '')

/** A part of a path as people read it: `bücher`, not `b%C3%BCcher`. */
function readable(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

/** How `address`, written as `written` in the reply, reads; `null` for a link that keeps its words and gets no icon: mail, `usualbot://`, a file path, anything but a web address. */
export function inlineLink(address: string, written: string): InlineLink | null {
  const url = webAddress(address)
  if (!url) return null
  const tracked = trackedLink(address)
  let kind: InlineLinkKind = 'page'
  let short: string
  if (tracked?.kind === 'pullRequest') {
    kind = 'pullRequest'
    short = `#${tracked.number}`
  } else if (tracked) {
    kind = 'linearIssue'
    short = trackedLabel(tracked)
  } else {
    const issue = issueNumber(url)
    if (issue !== null) {
      kind = 'issue'
      short = `#${issue}`
    } else {
      // An international name reads as written, not as its encoded `xn--` form.
      const isEncoded = /(^|\.)xn--/.test(url.hostname)
      short = pageLabel(url, (isEncoded ? writtenHost(written) : null) ?? url.hostname)
    }
  }
  // Markdown words ("the search dashboard") are kept; only the address itself is shortened.
  return { kind, label: isAddress(written, url) ? short : written, tracked }
}

/** The host as the reply wrote it, lowercased: between the scheme and the path. */
function writtenHost(written: string): string | null {
  const host = /^(?:[a-z]+:\/\/)?([^/?#:@]*)/i.exec(written)?.[1].toLowerCase() ?? ''
  return host === '' || host.includes(' ') ? null : host
}

/** `github.com/<owner>/<repo>/issues/<n>`, as `trackedLink` reads a pull request's. */
function issueNumber(url: URL): string | null {
  if (bareHost(url.hostname) !== 'github.com' || url.port || url.username) return null
  const parts = pathParts(url)
  return parts.length >= 4 && parts[2] === 'issues' && /^[1-9][0-9]{0,9}$/.test(parts[3]) ? parts[3] : null
}

/** The host without `www.`, then the path when every part of it is a word; the host alone for a path with an id, a file name or a query. A fragment (`#limits`) is left off either way. */
function pageLabel(url: URL, host: string): string {
  const site = bareHost(host)
  const parts = pathParts(url).map(readable)
  return cutLabel(url.search === '' && parts.length > 0 && parts.every(isWord) ? `${site}/${parts.join('/')}` : site)
}

/** A word, for a page's path: letters, with `-` or `_` between them and at most two digits ("getting-started", "v2"). Not a number, not an id or a hash ("8f3a2c"), and not a file name ("index.html"). */
function isWord(part: string): boolean {
  if (!/\p{L}/u.test(part) || !/^[\p{L}\p{M}\p{N}_-]+$/u.test(part)) return false
  const digits = part.match(/\p{N}/gu)?.length ?? 0
  return digits <= 2 && !(digits > 0 && /^[0-9a-f-]+$/i.test(part))
}

/** The first 13 characters, "…", then the last 14, for a label longer than `longestLinkLabel`. */
export function cutLabel(label: string): string {
  const letters = Array.from(label)
  return letters.length > longestLinkLabel ? `${letters.slice(0, 13).join('')}…${letters.slice(-14).join('')}` : label
}

/** `label` with a zero-width space after each `/`, `.`, `-`, `?`, `&` and `=` inside it: the only places a narrow column may break it. */
export function breakableLabel(label: string): string {
  return label.replace(/[/.\-?&=](?=.)/gu, '$&\u200B')
}

/** Whether the label leaves out where the link goes, so its card says it: a pull request's or issue's number, an address cut short, or words of the reply's own. An address shown whole needs no card. */
export function hidesAddress(link: InlineLink, address: string): boolean {
  const url = webAddress(address)
  if (link.kind !== 'page' || !url) return true
  return link.label !== bareHost(url.hostname) + readable(url.pathname).replace(/\/+$/, '') || url.search !== '' || url.hash !== ''
}

/** Whether the reply wrote the address itself, with or without its scheme or a closing slash, rather than words of its own. */
function isAddress(written: string, url: URL): boolean {
  const bare = (text: string) =>
    text
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/+$/, '')
  const words = written.trim()
  if (words === '' || words.includes(' ')) return false
  const address = bare(url.href)
  const read = webAddress(words.includes('://') ? words : `http://${words}`)
  return [bare(words), read ? bare(read.href) : null].some((text) => text !== null && (text === address || `www.${text}` === address))
}

// MARK: - The card over a link

/** "Merged · PR #128", "PR #128" with no state yet, "Issue #254", or a page's site. */
export function linkCardState(link: InlineLink, status: TrackedLinkStatus | null, address: string): string {
  const url = webAddress(address)
  const name = link.tracked ? trackedLabel(link.tracked) : link.kind === 'issue' ? `Issue #${url ? (issueNumber(url) ?? '') : ''}` : url ? bareHost(url.hostname) : address
  return status ? `${status.name} · ${name}` : name
}

/** About what two lines of the card's title hold. */
const longestAddress = 72

/** The title, once Hermes said it; a page's full address, cut in its middle past what two lines hold. */
export function linkCardTitle(link: InlineLink, status: TrackedLinkStatus | null, address: string): string | null {
  if (link.kind !== 'page') return status?.title || null
  return address.length > longestAddress ? `${address.slice(0, longestAddress / 2)}…${address.slice(-longestAddress / 2)}` : address
}

/** A pull request's or issue's repository: "github.com/usual-demo/docs-site". */
export function linkCardPlace(link: InlineLink, address: string): string | null {
  const url = webAddress(address)
  if (link.kind === 'page' || !url) return null
  return [bareHost(url.hostname), ...pathParts(url).slice(0, link.kind === 'linearIssue' ? 1 : 2)].join('/')
}

/** What a screen reader hears for the icon: "Pull request 128, Merged". */
export function linkSpoken(link: InlineLink, status: TrackedLinkStatus | null): string | null {
  if (link.kind === 'page') return null
  const kind = link.kind === 'pullRequest' ? 'Pull request' : 'Issue'
  return status ? `${kind}, ${status.name}` : kind
}

/** At most this many lookups for one reply's links. */
export const linkLookups = 6
