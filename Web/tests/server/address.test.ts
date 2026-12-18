import { describe, expect, it } from 'vitest'
import { normalizeAddress } from '../../server/address'

describe('normalizeAddress', () => {
  it('uses http for private and tailnet addresses', () => {
    expect(normalizeAddress('100.101.102.103:9119')).toBe('http://100.101.102.103:9119')
  })

  it('takes plain http to a .localhost name, which is always this machine', () => {
    expect(normalizeAddress('http://hermes.localhost:9311')).toBe('http://hermes.localhost:9311')
    expect(normalizeAddress('hermes.localhost:9311')).toBe('http://hermes.localhost:9311')
  })

  it('uses https for MagicDNS and router names typed without a scheme, as the Mac does, and takes http typed out', () => {
    expect(normalizeAddress('hermes.tailnet-1234.ts.net')).toBe('https://hermes.tailnet-1234.ts.net')
    expect(normalizeAddress('hermes.lan:9119')).toBe('https://hermes.lan:9119')
    expect(normalizeAddress('hermes.home.arpa')).toBe('https://hermes.home.arpa')
    expect(normalizeAddress('http://hermes.tailnet-1234.ts.net:9119')).toBe('http://hermes.tailnet-1234.ts.net:9119')
    expect(normalizeAddress('hermes:9119')).toBe('http://hermes:9119')
  })

  it('uses https for public names', () => {
    expect(normalizeAddress('hermes.example.com')).toBe('https://hermes.example.com')
  })
})
