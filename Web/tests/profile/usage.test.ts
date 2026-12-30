import { describe, expect, it } from 'vitest'
import { GatewayHTTPFailure } from '@/gateway/http'
import { makeContact } from '@/model/contact'
import { chatWarningText, limitCardWords, limitName, parseModelOptions, planLimitWarning, type ModelProvider, roomWarningText } from '@/model/usage/planLimit'
import { newer, PlanLimitOverview, planFrom, sameLogin } from '@/model/usage/PlanLimitOverview'
import { UsageOverview } from '@/model/usage/UsageOverview'
import { combineReports, dailyUsage, emptyReport, parseUsageReport, reportTotal, startOfDay, type UsageReport } from '@/model/usage/usageReport'
import { addingDismissed } from '@/features/usage/dismissedLimits'
import { demoUsageReport, noise } from '@/demo/profileUsage'
import { FakeLink } from '../model/fakes'

const answer = {
  daily: [
    { day: '2026-11-03', input_tokens: 300, cache_read_tokens: 1000, output_tokens: 50, reasoning_tokens: 20 },
    { day: '2026-11-02', input_tokens: 100, cache_read_tokens: null, output_tokens: 10 },
    { day: 'yesterday', input_tokens: 5 }
  ],
  totals: { total_input: 400, total_cache_read: 1000, total_output: 60, total_reasoning: 20, total_api_calls: 7, total_estimated_cost: 0.12, total_actual_cost: 0 },
  by_task: [
    { task: 'title_generation', input_tokens: 10, output_tokens: 2, api_calls: 1, estimated_cost: 0.001 },
    { task: 'compression', input_tokens: 90, output_tokens: 30, api_calls: 2, estimated_cost: 0.01 },
    { task: '', input_tokens: 99 }
  ]
}

const day = (text: string) => {
  const [year, month, date] = text.split('-').map(Number)
  return new Date(year!, month! - 1, date!).getTime()
}

describe('a usage report', () => {
  it('reads the gateway’s answer', () => {
    const report = parseUsageReport(answer)
    expect(report.main).toEqual({ fresh: 400, reused: 1000, written: 60, thinking: 20 })
    expect(report.days.map((entry) => entry.date)).toEqual([day('2026-11-02'), day('2026-11-03')])
    expect(report.days[0]!.tokens).toEqual({ fresh: 100, reused: 0, written: 10, thinking: 0 })
    expect(report.jobs).toEqual([
      { name: 'compression', tokens: 120, calls: 2 },
      { name: 'title_generation', tokens: 12, calls: 1 }
    ])
    expect(report.calls).toBe(7)
    expect(report.cost!.amount).toBeCloseTo(0.131)
    expect(report.cost!.isEstimate).toBe(true)
    expect(reportTotal(report)).toBe(1460 + 132)
    expect(() => parseUsageReport({ daily: [] })).toThrow()
  })

  it('prefers the provider’s bill to Hermes’s estimate', () => {
    const report = parseUsageReport({ totals: { total_actual_cost: 2.5, total_estimated_cost: 3 } })
    expect(report.cost).toEqual({ amount: 2.5, isEstimate: false })
    expect(parseUsageReport({ totals: {} }).cost).toBeUndefined()
  })

  it('adds Bots up by day and by job', () => {
    const a = parseUsageReport(answer)
    const b: UsageReport = { ...emptyReport(), days: [{ date: day('2026-11-03'), tokens: { fresh: 1, reused: 1, written: 1, thinking: 0 } }], jobs: [{ name: 'vision', tokens: 500, calls: 1 }], calls: 1, cost: { amount: 1, isEstimate: false } }
    const both = combineReports([a, b])
    expect(both.days).toHaveLength(2)
    expect(both.days[1]!.tokens.fresh).toBe(301)
    expect(both.jobs.map((job) => job.name)).toEqual(['vision', 'compression', 'title_generation'])
    expect(both.calls).toBe(8)
    expect(both.cost!.isEstimate).toBe(true)
  })

  it('fills every day of the period, keeping an earlier listed day', () => {
    const report = parseUsageReport(answer)
    const today = day('2026-11-05') + 15 * 3_600_000
    const days = dailyUsage(report, 3, today)
    expect(days.map((entry) => entry.date)).toEqual([day('2026-11-02'), day('2026-11-03'), day('2026-11-04'), day('2026-11-05')])
    expect(days[2]!.tokens.fresh).toBe(0)
    expect(dailyUsage(emptyReport(), 7, today)).toHaveLength(7)
  })

  it('makes up the same demo numbers every time, agreeing across periods', () => {
    expect(noise('forge', 3)).toBe(noise('forge', 3))
    expect(noise('forge', 3)).toBeGreaterThanOrEqual(0)
    expect(noise('forge', 3)).toBeLessThan(1)
    const now = day('2026-11-05') + 12 * 3_600_000
    const week = demoUsageReport('forge', 7, now)
    const month = demoUsageReport('forge', 30, now)
    expect(month.days.slice(-week.days.length)).toEqual(week.days)
    // Forge doesn't work weekends.
    expect(week.days.every((entry) => ![0, 6].includes(new Date(entry.date).getDay()))).toBe(true)
    expect(week.days.at(-1)!.date).toBe(startOfDay(now))
    expect(demoUsageReport('nobody', 7, now)).toEqual(emptyReport())
  })
})

describe('the usage overview', () => {
  const forge = makeContact({ id: 'forge', name: 'Forge' })
  const atlas = makeContact({ id: 'atlas', name: 'Atlas' })
  const report = (tokens: number): UsageReport => ({ ...emptyReport(), main: { fresh: tokens, reused: 0, written: 0, thinking: 0 }, calls: 1 })

  it('loads every Bot, most used first, leaving out those that used nothing', async () => {
    const asked: string[] = []
    const overview = new UsageOverview(
      () => [forge, atlas, makeContact({ id: 'idle', name: 'Idle' })],
      async (profile, days) => {
        asked.push(`${profile}:${days}`)
        return profile === 'idle' ? emptyReport() : report(profile === 'atlas' ? 900 : 100)
      },
      () => 1_000
    )
    expect(overview.isStale).toBe(true)
    await overview.refresh()
    expect(asked).toEqual(['forge:7', 'atlas:7', 'idle:7'])
    expect(overview.phase).toBe('ready')
    expect(overview.bots.map((bot) => bot.contact.id)).toEqual(['atlas', 'forge'])
    expect(overview.isStale).toBe(false)
    expect(reportTotal(overview.combined)).toBe(1000)
    overview.setPeriod(30)
    expect(overview.phase).toBe('loading')
    expect(overview.isStale).toBe(true)
  })

  it('says when the gateway is too old for usage', async () => {
    const overview = new UsageOverview(
      () => [forge],
      async () => {
        throw new GatewayHTTPFailure(404, 'Not Found', { detail: 'Not Found' })
      }
    )
    await overview.refresh()
    expect(overview.phase).toBe('unsupported')
  })

  it('fails with a reason, and keeps older numbers when a refresh fails', async () => {
    let fails = true
    const overview = new UsageOverview(
      () => [forge, atlas],
      async (profile) => {
        if (fails) throw new GatewayHTTPFailure(500, 'Boom', null)
        if (profile === 'atlas') throw new GatewayHTTPFailure(404, 'Profile atlas not found', { detail: 'Profile atlas not found' })
        return report(10)
      }
    )
    await overview.refresh()
    expect(overview.phase).toBe('failed')
    expect(overview.failure).not.toBeNull()
    fails = false
    await overview.refresh()
    expect(overview.phase).toBe('ready')
    expect(overview.bots.map((bot) => bot.contact.id)).toEqual(['forge'])
    expect(overview.problems[0]).toMatch(/^Couldn’t load Atlas’s usage: /)
    fails = true
    await overview.refresh()
    expect(overview.bots).toHaveLength(1)
    expect(overview.problems[0]).toMatch(/^Couldn’t refresh: /)
  })
})

describe('plan limits', () => {
  const now = Date.parse('2026-11-02T10:00:00Z')
  const anthropic = (week: number, resets = now + 3 * 86_400_000): ModelProvider => ({
    slug: 'anthropic',
    name: 'Anthropic',
    models: ['claude-sonnet-5-5'],
    limits: [
      { label: 'Current session', usedPercent: 34, resetsAt: now + 7_200_000, scope: 'account' },
      { label: 'Current week', usedPercent: week, resetsAt: resets, scope: 'account' },
      { label: 'Opus week', usedPercent: 97, resetsAt: resets, scope: 'model' }
    ]
  })

  it('reads limits from the model catalog', () => {
    const options = {
      provider: 'anthropic',
      model: 'claude-sonnet-5-5',
      providers: [
        { slug: 'anthropic', name: 'Anthropic', models: [{ id: 'claude-sonnet-5-5' }], usage: { windows: [{ label: 'Current week', used_percent: 91, resets_at: '2026-11-05T10:00:00+00:00' }, { label: 'Broken' }] } },
        { slug: 'empty', models: [] }
      ]
    }
    const parsed = parseModelOptions(options)
    expect(parsed.providers).toHaveLength(1)
    expect(parsed.providers[0]!.limits).toEqual([{ label: 'Current week', usedPercent: 91, resetsAt: Date.parse('2026-11-05T10:00:00Z'), scope: 'account' }])
    expect(planFrom(options)).toMatchObject({ model: 'claude-sonnet-5-5', provider: { slug: 'anthropic' } })
  })

  it('warns from 90%, about the fullest limit that stops the model', () => {
    expect(planLimitWarning(anthropic(80), 'claude-sonnet-5-5')).toBeNull()
    const warning = planLimitWarning(anthropic(91), 'claude-sonnet-5-5')!
    expect(warning.limit.label).toBe('Current week')
    expect(warning.dismissKey).toBe(`anthropic|Current week|90|${Math.floor((now + 3 * 86_400_000) / 1000)}`)
    // The Opus limit stops only Opus.
    expect(planLimitWarning(anthropic(91), 'claude-opus-5-5')!.limit.label).toBe('Opus week')
    // A new band warns again.
    expect(planLimitWarning(anthropic(96), 'claude-sonnet-5-5')!.dismissKey).toContain('|95|')
    expect(limitName({ label: 'Opus week', usedPercent: 0, scope: 'model' })).toBe('weekly Opus')
    expect(limitName({ label: 'Current session', usedPercent: 0, scope: 'account' })).toBe('5-hour')
  })

  it('says it in a sentence for a chat and a room', () => {
    const warning = planLimitWarning(anthropic(91.7), 'claude-sonnet-5-5')!
    expect(chatWarningText(warning, 'Forge', now)).toMatch(/^You’ve used 91% of Anthropic’s weekly limit\. It resets .+\.$/)
    expect(roomWarningText(warning, ['Forge', 'Atlas'], now)).toMatch(/^You’ve used 91% of Anthropic’s weekly limit, which Forge and Atlas run on\. It resets /)
    const usedUp = planLimitWarning(anthropic(100), 'claude-sonnet-5-5')!
    expect(chatWarningText(usedUp, 'Forge', now)).toMatch(/^Anthropic’s weekly limit is used up\. Forge can reply again .+\. Or switch its model\.$/)
    expect(roomWarningText(planLimitWarning(anthropic(100, now - 1), 'claude-sonnet-5-5')!, ['Forge'], now)).toBe('Anthropic’s weekly limit is used up, so Forge can’t reply.')
  })

  it('groups Bots on one login and warns a room once', async () => {
    const forge = makeContact({ id: 'forge', name: 'Forge' })
    const atlas = makeContact({ id: 'atlas', name: 'Atlas' })
    const link = new FakeLink()
    link.answers['model.options'] = (params) => ({
      provider: 'anthropic',
      model: 'claude-sonnet-5-5',
      providers: [
        {
          slug: 'anthropic',
          name: 'Anthropic',
          models: ['claude-sonnet-5-5'],
          usage: { windows: [{ label: 'Current week', used_percent: params.profile === 'forge' ? 92 : 93, resets_at: '2026-11-05T10:00:00+00:00' }] }
        }
      ]
    })
    const overview = PlanLimitOverview.onGateway(() => [forge, atlas], () => link)
    await overview.refresh()
    expect(link.sent.map((call) => call.params)).toEqual([{ profile: 'forge' }, { profile: 'atlas' }])
    expect(overview.accounts).toHaveLength(1)
    expect(overview.accounts[0]!.bots.map((bot) => bot.id)).toEqual(['forge', 'atlas'])
    expect(overview.accounts[0]!.provider.limits[0]!.usedPercent).toBe(93)
    const room = overview.warning([forge, atlas])!
    expect(room.members.map((member) => member.id)).toEqual(['forge', 'atlas'])
    // Read again only after five minutes.
    await overview.refresh()
    expect(link.sent).toHaveLength(2)
    // The gateway's own card has it once too, for both.
    expect(overview.warnings).toHaveLength(1)
    expect(overview.warnings[0]!.members.map((member) => member.id)).toEqual(['forge', 'atlas'])
  })

  it('says a limit on one card, however many Bots it has', () => {
    const near = planLimitWarning(anthropic(91), 'claude-sonnet-5-5')!
    expect(limitCardWords(near, ['Forge'], now).title).toMatch(/^91% of .+ limit used$/)
    expect(limitCardWords(near, ['Forge', 'Atlas', 'Ops', 'Tutor'], now).detail).toContain('for Forge, Atlas, and 2 more.')
    const over = limitCardWords(planLimitWarning(anthropic(100), 'claude-sonnet-5-5')!, ['Forge'], now)
    expect(over.title).toMatch(/limit is used up$/)
    expect(over.detail).toMatch(/^Forge can reply again /)
  })

  it('tells logins apart by their reset times', () => {
    const a = anthropic(91)
    expect(sameLogin(a, anthropic(95))).toBe(true)
    expect(sameLogin(a, anthropic(91, now + 9 * 86_400_000))).toBe(false)
    expect(newer(a, anthropic(95)).limits[1]!.usedPercent).toBe(95)
  })

  it('remembers the last 20 dismissed warnings', () => {
    let keys: string[] = []
    for (let index = 0; index < 25; index++) keys = addingDismissed(`k${index}`, keys)
    expect(keys).toHaveLength(20)
    expect(keys[0]).toBe('k5')
    expect(keys.at(-1)).toBe('k24')
  })
})
