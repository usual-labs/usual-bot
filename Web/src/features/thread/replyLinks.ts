/**
 * Port of UsualUI/Thread/LinkPreviews.swift's `links`: the pull requests and issues a reply links to.
 */
import { type TrackedLink, trackedLink } from '@/model/chat/trackedLink'

/** More would bury the reply under its links. */
export const chipLimit = 6

/** Code, `MEDIA:` and widget lines, and pictures, link to nothing worth a chip. */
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

/** The http(s) pages a reply links to, in order, each once: links in its words and tables, not pictures or code. */
export function replyLinks(markdown: string): string[] {
  const links = new Set<string>()
  for (const match of prose(markdown).matchAll(linkPattern)) {
    const raw = match[1] ?? match[2] ?? match[3] ?? ''
    let url: URL
    try {
      url = new URL(raw.startsWith('www.') ? `https://${raw}` : raw)
    } catch {
      continue
    }
    if ((url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '') links.add(url.href)
  }
  return [...links]
}

/** A reply's pull requests and issues, each once, for a chip with their state. */
export function trackedIn(markdown: string): { url: string; link: TrackedLink }[] {
  const found = new Map<string, { url: string; link: TrackedLink }>()
  for (const url of replyLinks(markdown)) {
    const link = trackedLink(url)
    const key = JSON.stringify(link)
    if (link && !found.has(key)) found.set(key, { url, link })
  }
  return [...found.values()].slice(0, chipLimit)
}

/** An address as people read it: `…` rather than `%E2%80%A6`. */
export function readableURL(url: string): string {
  try {
    return decodeURI(url)
  } catch {
    return url
  }
}
