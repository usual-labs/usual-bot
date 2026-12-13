/**
 * Port of UsualUI/Thread/LinkPreviews.swift's `LinkPreviewRow.found`, `links` and
 * `LinkPreviewStore`: which pages a reply links to, and what each says about itself.
 *
 * A browser can't read another site's page, so our server fetches it (server/linkPreview.ts),
 * where the Mac uses LinkPresentation on the device. The demo fetches nothing: its cards use
 * made-up titles.
 */
import { type LinkPreviewInfo, linkPreviewPath } from '@shared/linkPreview'
import { type TrackedLink, trackedLink } from '@/model/chat/trackedLink'

/** More would bury the reply under its links. */
export const pageLimit = 3
export const chipLimit = 6

/** Code, `MEDIA:` and widget lines, and pictures, link to nothing worth a card. */
function prose(markdown: string): string {
  return markdown
    .replace(/(^|\n)[ \t>]*(```|~~~)[\s\S]*?(\n[ \t>]*\2[^\n]*|$)/g, '\n')
    .replace(/(`+)[\s\S]*?\1/g, ' ')
    .split('\n')
    .filter((line) => !/^\s*(MEDIA:|::)/.test(line))
    .join('\n')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
}

// A Markdown link's address, an autolink, or an address in the words (GFM's `https://…` and `www.…`).
const linkPattern = /\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^)]*["'])?\s*\)|<(https?:\/\/[^>\s]+)>|\b((?:https?:\/\/|www\.)[^\s<>"'`]+[^\s<>"'`.,;:!?)\]}*_~])/gi

/**
 * The http(s) pages a reply links to, in order, each once and at most `limit`: links in its words
 * and tables, not pictures or code.
 */
export function replyLinks(markdown: string, excluding: ReadonlySet<string> = new Set(), limit = pageLimit): string[] {
  const seen = new Set<string>()
  for (const each of excluding) {
    seen.add(each)
    try {
      seen.add(new URL(each).href)
    } catch {
      // Not an address: only as written.
    }
  }
  const links: string[] = []
  for (const match of prose(markdown).matchAll(linkPattern)) {
    if (links.length >= limit) break
    const raw = match[1] ?? match[2] ?? match[3] ?? ''
    let url: URL
    try {
      url = new URL(raw.startsWith('www.') ? `https://${raw}` : raw)
    } catch {
      continue
    }
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.hostname === '') continue
    if (seen.has(url.href) || seen.has(raw)) continue
    seen.add(url.href)
    links.push(url.href)
  }
  return links
}

export interface FoundLinks {
  /** Pull requests and issues, each once, for a chip with their state. */
  tracked: { url: string; link: TrackedLink }[]
  /** The other pages, for a card. */
  pages: string[]
}

/** A reply's pull requests and issues, each once, and the other pages it links to. `excluding`: pages its Sources already show. */
export function foundLinks(markdown: string, excluding: ReadonlySet<string> = new Set()): FoundLinks {
  const found: FoundLinks = { tracked: [], pages: [] }
  const keys = new Set<string>()
  for (const url of replyLinks(markdown, excluding, pageLimit + chipLimit)) {
    const link = trackedLink(url)
    if (link) {
      const key = JSON.stringify(link)
      if (found.tracked.length < chipLimit && !keys.has(key)) {
        keys.add(key)
        found.tracked.push({ url, link })
      }
    } else if (found.pages.length < pageLimit) {
      found.pages.push(url)
    }
  }
  return found
}

/** The site, as people say it: "swift.org" for "https://www.swift.org/blog". */
/** An address as people read it: `…` rather than `%E2%80%A6`. */
export function readableURL(url: string): string {
  try {
    return decodeURI(url)
  } catch {
    return url
  }
}

export function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || url
  } catch {
    return url
  }
}

// Pages' previews, fetched once each while the page is open. One that couldn't be fetched isn't
// kept, so it's tried again when its card next shows.
const kept = new Map<string, LinkPreviewInfo>()
const loading = new Map<string, Promise<LinkPreviewInfo | null>>()

export function keptPreview(url: string): LinkPreviewInfo | null {
  return kept.get(url) ?? null
}

export function loadPreview(url: string): Promise<LinkPreviewInfo | null> {
  const known = kept.get(url)
  if (known) return Promise.resolve(known)
  const running = loading.get(url)
  if (running) return running
  const task = fetch(`${linkPreviewPath}?${new URLSearchParams({ url }).toString()}`)
    .then(async (response) => (response.ok ? ((await response.json()) as LinkPreviewInfo) : null))
    .catch(() => null)
    .then((preview) => {
      loading.delete(url)
      if (preview) {
        if (kept.size >= 100) kept.delete(kept.keys().next().value!)
        kept.set(url, preview)
      }
      return preview
    })
  loading.set(url, task)
  return task
}

/** The demo's previews: it fetches nothing, so its links show made-up titles (`DemoLinkPreviews`). */
const demoTitles: Record<string, string> = {
  'https://search.example.org/hybrid-search': 'Hybrid search, explained',
  'https://docs.example.com/search/stats': 'Docs search · Stats',
  'https://docs.example.com/search/limits': 'Search limits · Docs'
}

export function demoPreview(url: string): LinkPreviewInfo {
  return { title: demoTitles[url] ?? null, icon: null }
}
