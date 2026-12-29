/** Settings › Usage: a Bot's share. */
import { describe, expect, it } from 'vitest'
import { emptyReport, type UsageReport } from '@/model/usage/usageReport'
import { usageAmount } from '@/features/usage/UsageParts'

const report = (cost: UsageReport['cost']): UsageReport => ({ ...emptyReport(), main: { fresh: 1_000_000, reused: 200_000, written: 34_000, thinking: 0 }, cost })

describe('a Bot’s share of usage', () => {
  it('is its cost', () => {
    expect(usageAmount(report({ amount: 1.2, isEstimate: true }))).toBe('$1.20')
  })

  it('falls back to the tokens when Hermes doesn’t know the cost', () => {
    expect(usageAmount(report(undefined))).toMatch(/M$/u)
  })
})
