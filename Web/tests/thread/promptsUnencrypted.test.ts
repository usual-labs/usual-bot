import { describe, expect, it } from 'vitest'
import { promptsUnencrypted } from '@/model/gateway/chats'

describe('promptsUnencrypted', () => {
  const secure = { isSecureContext: true, origin: 'https://bot.example.com' }

  it('is private when both hops are', () => {
    expect(promptsUnencrypted(secure, 'https://hermes.example.com')).toBe(false)
    expect(promptsUnencrypted(secure, 'http://127.0.0.1:9119')).toBe(false)
  })

  it('counts the gateway hop: plain http off the machine', () => {
    expect(promptsUnencrypted(secure, 'http://192.168.1.20:9119')).toBe(true)
    expect(promptsUnencrypted(secure, 'http://hermes.example.com')).toBe(true)
  })

  it('trusts a tunnel on the gateway hop', () => {
    expect(promptsUnencrypted(secure, 'http://100.101.102.103:9119')).toBe(false)
    expect(promptsUnencrypted(secure, 'http://hermes.tail1234.ts.net:9119')).toBe(false)
  })

  it('counts the page hop: this page in plain http over the network', () => {
    const plainPage = { isSecureContext: false, origin: 'http://192.168.1.20:5173' }
    expect(promptsUnencrypted(plainPage, 'https://hermes.example.com')).toBe(true)
  })

  it('keeps the page hop private on this machine or over a tunnel', () => {
    expect(promptsUnencrypted({ isSecureContext: true, origin: 'http://localhost:5173' }, 'https://hermes.example.com')).toBe(false)
    expect(promptsUnencrypted({ isSecureContext: false, origin: 'http://100.101.102.103:5173' }, 'https://hermes.example.com')).toBe(false)
  })

  it('judges the gateway alone without a page', () => {
    expect(promptsUnencrypted(null, 'https://hermes.example.com')).toBe(false)
    expect(promptsUnencrypted(null, 'http://192.168.1.20:9119')).toBe(true)
  })
})
