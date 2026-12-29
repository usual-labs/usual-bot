/** Whether others on a network could read what's on its way to the gateway. One rule, for every place that types a secret. */

/**
 * Plain `http` that leaves the machine outside a tunnel. Loopback stays on the machine
 * (`*.localhost` too, which resolves there) and Tailscale encrypts its traffic itself.
 */
export function isUnencrypted(address: string): boolean {
  try {
    const url = new URL(address)
    if (url.protocol !== 'http:') return false
    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
    if (host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '::1') return false
    if (host.endsWith('.ts.net') || host.startsWith('fd7a:115c:a1e0:')) return false
    const octets = /^(\d+)\.(\d+)\./.exec(host)
    if (octets && Number(octets[1]) === 100 && Number(octets[2]) >= 64 && Number(octets[2]) <= 127) return false
    return true
  } catch {
    return false
  }
}

/**
 * Whether what you type can be read on its way to the gateway. A page takes two hops: to the server
 * it came from, then from there to the gateway. The first is private on a secure page (`https`, or
 * this machine) and the second follows the gateway's address.
 */
export function typedUnencrypted(page: { isSecureContext: boolean; origin: string } | null, gatewayAddress: string): boolean {
  const pageHop = page !== null && !page.isSecureContext && isUnencrypted(page.origin)
  return pageHop || isUnencrypted(gatewayAddress)
}
