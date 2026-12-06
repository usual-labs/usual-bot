import { describe, expect, it } from 'vitest'
import { hostAllowed, refusal } from '../../server/security'

describe('hostAllowed', () => {
  it('accepts addresses, localhost and tailnet names', () => {
    expect(hostAllowed('100.101.102.103:8080', [])).toBe(true)
    expect(hostAllowed('[::1]:8080', [])).toBe(true)
    expect(hostAllowed('localhost:5173', [])).toBe(true)
    expect(hostAllowed('usual-bot.tail1234.ts.net', [])).toBe(true)
  })

  it('refuses other names unless listed, which stops DNS rebinding', () => {
    expect(hostAllowed('evil.example.com', [])).toBe(false)
    expect(hostAllowed('bot.example.com', ['bot.example.com'])).toBe(true)
    expect(hostAllowed('', [])).toBe(false)
  })
})

describe('refusal', () => {
  const host = '100.101.102.103:8080'

  it('lets the page itself and non-browser clients in', () => {
    expect(refusal({ host, origin: `http://${host}`, secFetchSite: 'same-origin' }, [])).toBeNull()
    expect(refusal({ host }, [])).toBeNull()
  })

  it('refuses other websites', () => {
    expect(refusal({ host, origin: 'https://hermes.example.com', secFetchSite: 'cross-site' }, [])).not.toBeNull()
    expect(refusal({ host, origin: 'https://hermes.example.com' }, [])).not.toBeNull()
    expect(refusal({ host, secFetchSite: 'same-site' }, [])).not.toBeNull()
  })
})
