/** Settings › Usage in the Simple view (UsualUI/Settings/UsageSettings.swift's `BotUsageRow`). */
import { describe, expect, it } from 'vitest'
import { emptyReport, type UsageReport } from '@/model/usage/usageReport'
import { usageAmount } from '@/features/usage/UsageParts'

const report = (cost: UsageReport['cost']): UsageReport => ({ ...emptyReport(), main: { fresh: 1_000_000, reused: 200_000, written: 34_000, thinking: 0 }, cost })

describe('a Bot’s share of usage', () => {
  it('leads with the cost in the Simple view', () => {
    expect(usageAmount(report({ amount: 1.2, isEstimate: true }), false)).toBe('$1.20')
  })

  it('shows the tokens and the cost in the Advanced view', () => {
    expect(usageAmount(report({ amount: 1.2, isEstimate: true }), true)).toMatch(/^1\.2\d?M · \$1\.20$/u)
  })

  it('falls back to the tokens when Hermes doesn’t know the cost', () => {
    expect(usageAmount(report(undefined), false)).toMatch(/M$/u)
  })
})
