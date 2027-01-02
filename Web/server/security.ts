import { isIP } from 'node:net'

/**
 * There's no login here: whoever reaches the page owns the gateways. So the server answers only on this
 * machine, which stops DNS rebinding, and only to its own page, so a website open in a browser can't drive
 * it (and, through it, a Bot's terminal).
 */
export function hostAllowed(hostHeader: string | undefined | null): boolean {
  const host = hostname(hostHeader)
  if (!host) return false
  // A rebinding attack needs a domain name; an IP address can't be one.
  if (isIP(host)) return true
  return host === 'localhost'
}

export interface SiteHeaders {
  host?: string | null
  origin?: string | null
  secFetchSite?: string | null
}

/** Why a request is refused, or null when it came from this server's own page (or not from a browser). */
export function refusal(headers: SiteHeaders): string | null {
  if (!hostAllowed(headers.host)) {
    return `Usual Bot’s server doesn’t answer at ${headers.host ?? 'that address'}.`
  }
  const site = headers.secFetchSite?.toLowerCase()
  if (site && site !== 'same-origin' && site !== 'none') return 'Requests from other websites are refused.'
  if (headers.origin) {
    let origin: URL
    try {
      origin = new URL(headers.origin)
    } catch {
      return 'Requests from other websites are refused.'
    }
    if (origin.host.toLowerCase() !== (headers.host ?? '').toLowerCase()) return 'Requests from other websites are refused.'
  }
  return null
}

function hostname(header: string | undefined | null): string {
  const value = (header ?? '').trim().toLowerCase()
  if (!value) return ''
  if (value.startsWith('[')) return value.slice(1, value.indexOf(']'))
  return value.replace(/:\d+$/, '')
}

/** The page's own rules for what it may load. Widgets get their own sandboxed frames. */
export const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self' blob: data:",
  // A PDF opened in the file viewer is a blob: frame, which Chrome shows with its PDF plugin.
  "object-src 'self' blob:",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ')

/**
 * Whether a path may be passed to the gateway: its API, never its sign-in (`/api/auth/*`), which
 * only this server uses. Judged as the gateway reads it, decoded, so `%61uth` or `auth%2F` can't
 * slip by; encoded slashes, dot segments and empty segments are refused outright, and so are a
 * query and a fragment, which a socket's path would otherwise carry into the gateway's address.
 */
export function gatewayPathAllowed(path: string): boolean {
  if (/%2f|%5c|%3f|%23|[\\?#]/i.test(path)) return false
  let decoded: string
  try {
    decoded = decodeURIComponent(path)
  } catch {
    return false
  }
  const parts = decoded.split('/')
  if (parts[0] !== '' || parts.slice(1).some((part) => part === '' || part === '.' || part === '..')) return false
  const lower = decoded.toLowerCase()
  // A synced setting's keys: this server reads them, and the page never holds one (`syncKeys`).
  if (/^\/api\/plugins\/[^/]+\/synced\/[^/]+\/secrets$/.test(lower)) return false
  return lower.startsWith('/api/') && lower !== '/api/auth' && !lower.startsWith('/api/auth/')
}

/** A socket's close reason, cut to the 123 bytes a close frame holds (curly quotes take three). */
export function closeReason(text: string): string {
  const encoder = new TextEncoder()
  let reason = text
  while (encoder.encode(reason).length > 123) reason = reason.slice(0, -1)
  return reason
}
