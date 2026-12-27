/**
 * A gateway address as the server dials it: scheme, host and port, no path. Plain http is fine on a
 * tailnet or a home network and refused for public hosts, as on the Mac (GatewayAddress.swift).
 */
export function normalizeAddress(input: string): string {
  const raw = input.trim().replace(/\/+$/, '')
  if (!raw) throw new Error('Enter the gateway’s address.')
  // Without a scheme, private and tailnet addresses get http and the rest https, as on the Mac.
  let url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `http://${raw}`)
  if (!/^[a-z]+:\/\//i.test(raw) && !defaultsToHttp(url.hostname)) url = new URL(`https://${raw}`)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Use an http or https address.')
  if (url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== '/')) {
    throw new Error('Enter only the gateway’s address and port, like http://100.101.102.103:9119.')
  }
  if (url.protocol === 'http:' && !isPrivateHost(url.hostname)) {
    throw new Error('A gateway on the internet needs https. Plain http works only on a tailnet or a home network.')
  }
  return `${url.protocol}//${url.host}`
}

/**
 * A name the Mac gives `https` when typed without a scheme (GatewayAddress.isPrivate) still takes
 * `http` typed out: a MagicDNS name is often served with Tailscale's certificate, a router's names
 * with none. `*.localhost` is this machine, so `http`.
 */
function defaultsToHttp(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return isPrivateHost(host) && !host.endsWith('.ts.net') && !host.endsWith('.lan') && !host.endsWith('.home.arpa')
}

export function isPrivateHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  // `*.localhost` always resolves to this machine (RFC 6761), as a gateway with its own public name on loopback uses.
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.ts.net') || host.endsWith('.lan') || host.endsWith('.home.arpa')) {
    return true
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const [a = 0, b = 0] = host.split('.').map(Number)
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
  }
  // Only an IPv6 address has a colon: `hostname` leaves the port out.
  if (host.includes(':')) return host === '::1' || host.startsWith('fd') || host.startsWith('fc') || host.startsWith('fe80') || host.startsWith('fd7a:115c:a1e0')
  // A bare machine name (MagicDNS or a home router's) has no dot.
  return !host.includes('.')
}

/**
 * Whether the deployer's `USUALBOT_ALLOWED_GATEWAYS` lets this server connect to `address` (already
 * normalized). An empty list allows any. An entry is an address as the page takes one, or a host.
 */
export function isAllowedGateway(allowed: readonly string[], address: string): boolean {
  return !allowed.length || allowed.some((entry) => sameGateway(entry, address))
}

function sameGateway(allowed: string, address: string) {
  try {
    return normalizeAddress(allowed) === address
  } catch {
    return allowed.toLowerCase() === new URL(address).host.toLowerCase()
  }
}
