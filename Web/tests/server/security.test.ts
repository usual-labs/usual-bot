import { describe, expect, it } from 'vitest'
import { closeReason, gatewayPathAllowed, hostAllowed, refusal } from '../../server/security'

describe('hostAllowed', () => {
  it('accepts addresses and localhost', () => {
    expect(hostAllowed('100.101.102.103:8080')).toBe(true)
    expect(hostAllowed('[::1]:8080')).toBe(true)
    expect(hostAllowed('localhost:5173')).toBe(true)
  })

  it('refuses other names, which stops DNS rebinding', () => {
    expect(hostAllowed('evil.example.com')).toBe(false)
    expect(hostAllowed('usual-bot.tail1234.ts.net')).toBe(false)
    expect(hostAllowed('')).toBe(false)
  })
})

describe('refusal', () => {
  const host = '100.101.102.103:8080'

  it('lets the page itself and non-browser clients in', () => {
    expect(refusal({ host, origin: `http://${host}`, secFetchSite: 'same-origin' })).toBeNull()
    expect(refusal({ host })).toBeNull()
  })

  it('refuses other websites', () => {
    expect(refusal({ host, origin: 'https://hermes.example.com', secFetchSite: 'cross-site' })).not.toBeNull()
    expect(refusal({ host, origin: 'https://hermes.example.com' })).not.toBeNull()
    expect(refusal({ host, secFetchSite: 'same-site' })).not.toBeNull()
  })
})

describe('gatewayPathAllowed', () => {
  it('keeps synced keys from the page', () => {
    expect(gatewayPathAllowed('/api/plugins/usual-bot/synced')).toBe(true)
    for (const path of ['/api/plugins/usual-bot/synced/shades/secrets', '/api/plugins/usual-bot/synced/shades/%73ecrets', '/api/plugins/usual-bot/Synced/shades/secrets/']) expect(gatewayPathAllowed(path), path).toBe(false)
  })

  it('passes the gateway’s API', () => {
    expect(gatewayPathAllowed('/api/sessions/20261107_190336_63b5a5')).toBe(true)
    expect(gatewayPathAllowed('/api/plugins/usual-bot/settings')).toBe(true)
  })

  it('never its sign-in, however the path is written', () => {
    for (const path of ['/api/auth/ws-ticket', '/api/%61uth/ws-ticket', '/api/auth%2Fws-ticket', '/API/AUTH/me', '/api//auth/me', '/api/x/../auth/me', '/api/x/%2e%2e/auth/me', '/api/auth', '/'])
      expect(gatewayPathAllowed(path), path).toBe(false)
  })

  it('refuses what doesn’t decode', () => {
    expect(gatewayPathAllowed('/api/%E0%A4%A')).toBe(false)
  })

  it('refuses a query or a fragment in the path', () => {
    for (const path of ['/api/pty?ticket=mine', '/api/pty#x', '/api/pty%3Fticket=mine', '/api/pty%23x']) expect(gatewayPathAllowed(path), path).toBe(false)
  })
})

describe('closeReason', () => {
  it('fits a socket’s 123 bytes, curly apostrophes and all', () => {
    const message = 'Couldn’t reach the gateway at http://100.101.102.103:9119. Check that it’s running and that this server can reach it on your network.'
    const reason = closeReason(message)
    expect(new TextEncoder().encode(reason).length).toBeLessThanOrEqual(123)
    expect(message.startsWith(reason)).toBe(true)
    expect(closeReason('Short')).toBe('Short')
  })
})
