/** Which links a message's words hold and which of them open, apart from how they're drawn: the iPhone app shares these. */

import { appLinkParts, parseAppLink } from '@/model/links/appLink'

/** Only these open, in a new tab, or here when it's a link to the app itself; anything else stays words. */
export function safeLink(href: string | undefined): string | null {
  if (!href) return null
  if (parseAppLink(href)) return href
  try {
    const url = new URL(href, 'https://invalid.example/')
    if (url.origin === 'https://invalid.example') return null
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

/** A picture's path as written, decoded where it can be: `50%off.png` isn't an escape, and mustn't throw. */
export function decodedPath(source: string): string {
  try {
    return decodeURI(source)
  } catch {
    return source
  }
}

/**
 * Port of Links.swift's `detect`: only what reads as an address, `https://…`, `www.…` or
 * `name@host`. A file name such as `README.md` isn't a web site (`.md` is a country's domain).
 */
const linkPattern = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+[^\s<>"'`.,;:!?)\]}]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/gi

export type TextPart = { kind: 'text'; text: string } | { kind: 'link'; text: string; href: string }

/** `text` split into words and the addresses in them, each with where it opens. */
export function linkParts(text: string): TextPart[] {
  return appLinkParts(text).flatMap((part) => (part.isLink ? [{ kind: 'link' as const, text: part.text, href: part.text }] : webLinkParts(part.text)))
}

function webLinkParts(text: string): TextPart[] {
  const parts: TextPart[] = []
  let last = 0
  for (const match of text.matchAll(linkPattern)) {
    const at = match.index ?? 0
    if (at > last) parts.push({ kind: 'text', text: text.slice(last, at) })
    const words = match[0]
    const href = words.includes('@') && !words.includes('/') ? `mailto:${words}` : words.startsWith('www.') ? `https://${words}` : words
    parts.push({ kind: 'link', text: words, href })
    last = at + words.length
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) })
  return parts
}
