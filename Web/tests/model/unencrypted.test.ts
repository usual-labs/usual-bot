import { describe, expect, it } from 'vitest'
import { typedUnencrypted } from '@/model/gateway/unencrypted'

describe('typedUnencrypted', () => {
  const secure = { isSecureContext: true, origin: 'https://bot.example.com' }

  it('is private when both hops are', () => {
    expect(typedUnencrypted(secure, 'https://hermes.example.com')).toBe(false)
    expect(typedUnencrypted(secure, 'http://127.0.0.1:9119')).toBe(false)
  })

  it('counts the gateway hop: plain http off the machine', () => {
    expect(typedUnencrypted(secure, 'http://192.168.1.20:9119')).toBe(true)
    expect(typedUnencrypted(secure, 'http://hermes.example.com')).toBe(true)
  })

  it('trusts a tunnel on the gateway hop', () => {
    expect(typedUnencrypted(secure, 'http://100.101.102.103:9119')).toBe(false)
    expect(typedUnencrypted(secure, 'http://hermes.tail1234.ts.net:9119')).toBe(false)
  })

  it('counts the page hop: this page in plain http over the network', () => {
    const plainPage = { isSecureContext: false, origin: 'http://192.168.1.20:5173' }
    expect(typedUnencrypted(plainPage, 'https://hermes.example.com')).toBe(true)
  })

  it('keeps the page hop private on this machine or over a tunnel', () => {
    expect(typedUnencrypted({ isSecureContext: true, origin: 'http://localhost:5173' }, 'https://hermes.example.com')).toBe(false)
    expect(typedUnencrypted({ isSecureContext: false, origin: 'http://100.101.102.103:5173' }, 'https://hermes.example.com')).toBe(false)
  })

  it('judges the gateway alone without a page', () => {
    expect(typedUnencrypted(null, 'https://hermes.example.com')).toBe(false)
    expect(typedUnencrypted(null, 'http://192.168.1.20:9119')).toBe(true)
  })
})
