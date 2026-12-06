import { isIP } from 'node:net'

/**
 * There's no login here (decision Q23): whoever opens the page owns the gateways. So the server
 * does what the gateway does for its own page. It answers only at host names it trusts, which stops
 * DNS rebinding, and only to its own page, so another website open in the same browser can't drive
 * it (and, through it, a Bot's terminal).
 */
export function hostAllowed(hostHeader: string | undefined | null, extra: readonly string[]): boolean {
  const host = hostname(hostHeader)
  if (!host) return false
  // A rebinding attack needs a domain name; an IP address can't be one.
  if (isIP(host)) return true
  if (host === 'localhost' || host.endsWith('.ts.net')) return true
  return extra.some((allowed) => allowed.toLowerCase() === host)
}

export interface SiteHeaders {
  host?: string | null
  origin?: string | null
  secFetchSite?: string | null
}

/** Why a request is refused, or null when it came from this server's own page (or not from a browser). */
export function refusal(headers: SiteHeaders, extra: readonly string[]): string | null {
  if (!hostAllowed(headers.host, extra)) {
    return `This server isn’t set up to be opened at ${headers.host ?? 'that address'}. Add it to USUALBOT_HOSTS.`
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
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ')
