/**
 * Port of HermesKit/Stores/AppModel+Errors.swift and Gateway/GatewayError.swift: what went wrong,
 * in words for the page. On the web our server, not this browser, reaches the gateway, so "can't
 * reach" says what to check there.
 */
import { ApiFailure } from '@/api'
import { isDesktop, serverGone } from '@/lib/desktop'

/** The words for the errors the link and the model raise themselves. */
export const errorWords = {
  invalidResponse: 'The gateway sent a response Usual Bot doesn’t understand.',
  signInRequired: 'Your sign-in expired. Sign in again.',
  timedOut: 'The gateway took too long to answer.',
  disconnected: 'The connection to the gateway closed.',
  notConnected: 'Not connected to the gateway. Try again once it’s back.',
  serverUnreachable: isDesktop ? serverGone : 'Can’t reach the Usual Bot server. Check your connection.',
  noNetwork: 'This device is offline. Usual Bot reconnects when the network is back.'
} as const

/** A gateway as the words need it: its own name, and the address our server dials. */
export interface NamedGateway {
  name: string
  address: string
}

/** `host:port`, as the Mac's `GatewayAddress.displayName`. */
export function displayAddress(address: string): string {
  try {
    return new URL(address).host
  } catch {
    return address
  }
}

/**
 * A Tailscale address (100.64.0.0/10, fd7a:115c:a1e0::/48) or MagicDNS name (`*.ts.net`), which is
 * reached only while Tailscale is on and signed in to the same tailnet.
 */
export function isTailnet(address: string): boolean {
  let host: string
  try {
    host = new URL(address).hostname.toLowerCase().replace(/^\[|\]$/g, '')
  } catch {
    return false
  }
  if (host.endsWith('.ts.net') || host.startsWith('fd7a:115c:a1e0:')) return true
  const octets = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!octets) return false
  const second = Number(octets[2])
  return Number(octets[1]) === 100 && second >= 64 && second <= 127
}

/** Whether a call failed because it waited too long (the vendored client's own words). */
export function isTimeout(error: unknown): boolean {
  return error instanceof Error && /timed out/i.test(error.message)
}

/** "Can't reach" for a gateway our server couldn't dial, saying what to check. */
export function unreachableWords(gateway: NamedGateway): string {
  const name = gateway.name || displayAddress(gateway.address)
  if (isTailnet(gateway.address)) {
    return `Can’t reach ${name}. It’s a Tailscale address, so check that Tailscale is on and signed in ${isDesktop ? 'on this Mac' : 'where the Usual Bot server runs'}.`
  }
  return `Can’t reach ${name}. Check that it’s running and that ${isDesktop ? 'this Mac' : 'the Usual Bot server'} can reach it.`
}

/** An error in words for the page. `gateway`, when known, makes "can't reach" specific. */
export function describeError(error: unknown, gateway?: NamedGateway): string {
  if (error instanceof ApiFailure) {
    if (error.code === 'unreachable' && gateway) return unreachableWords(gateway)
    if (error.code === 'sign_in_required') return errorWords.signInRequired
    return error.message
  }
  if (isTimeout(error)) return errorWords.timedOut
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error) return error
  return 'Something went wrong. Try again.'
}

/**
 * What a closed socket says, from the relay's close code: 4401 is a sign-in that ended, 4502 a
 * gateway our server couldn't reach or that refused, 1006 a server this browser couldn't reach.
 * `null` for a close that needs no words (a normal one).
 */
export function describeClose(code: number, reason: string, gateway: NamedGateway, online = true): string | null {
  if (!online) return errorWords.noNetwork
  if (code === 4401) return errorWords.signInRequired
  if (code === 4502) {
    // The relay's reasons are cut at 120 characters; a refusal keeps its own words.
    if (!reason || /unreachable|couldn.t reach/i.test(reason)) return unreachableWords(gateway)
    const status = /gateway answered (\d+)/.exec(reason)?.[1]
    if (status) return `${gateway.name || displayAddress(gateway.address)} refused the connection (HTTP ${status}). Try again; if it keeps happening, check the gateway.`
    return reason
  }
  if (code === 1006 || code === 1001) return errorWords.serverUnreachable
  if (code === 1000) return null
  return reason || errorWords.disconnected
}
