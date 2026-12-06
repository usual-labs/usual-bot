import { describe, expect, it } from 'vitest'
import { normalizeAddress } from '../../server/address'

describe('normalizeAddress', () => {
  it('uses http for private and tailnet addresses', () => {
    expect(normalizeAddress('100.101.102.103:9119')).toBe('http://100.101.102.103:9119')
  })

  it('uses https for public names', () => {
    expect(normalizeAddress('hermes.example.com')).toBe('https://hermes.example.com')
  })
})
