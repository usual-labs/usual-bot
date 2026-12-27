import { isIP } from 'node:net'

/**
 * Where the app's screens may come from besides itself (View ▸ Load Screens From). That page gets
 * everything the app's own has, the signed-in gateways included, so only machines of yours count:
 * this Mac, the local network and Tailscale. Kept apart from Electron so it can be tested.
 */
export function pageAddress(text: string): string | null {
  const typed = text.trim()
  if (typed === '') return null
  let url: URL
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `http://${typed}`)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username !== '' || url.password !== '') return null
  return isYours(url.hostname) ? url.origin : null
}

function isYours(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (isIP(host) === 6) return host === '::1' || /^f[cd]/.test(host) || /^fe[89ab]/.test(host)
  if (isIP(host) === 4) {
    const [a, b] = host.split('.').map(Number) as [number, number]
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127)
  }
  return host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.ts.net')
}

/** The addresses to offer again, newest first. */
export function recentPages(address: string, before: readonly string[]): string[] {
  return [address, ...before.filter((other) => other !== address)].slice(0, 5)
}
