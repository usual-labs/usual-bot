/**
 * Port of HermesKit/Stores/Demo+Usage.swift and the plan limits in Demo.swift: made-up usage for
 * the demo's Bots. Forge codes most days, Ops runs nightly routines, Ledger works weekdays only.
 * Each period is cut from the same 90 days, so the numbers agree when you switch. The Claude login
 * is near its weekly limit, so chats and rooms warn.
 */
import type { ModelProvider } from '@/model/usage/planLimit'
import { addTokens, emptyReport, reportIsEmpty, startOfDay, type Tokens, tokenTotal, type UsageReport } from '@/model/usage/usageReport'

interface Habit {
  /** Tokens on a typical working day. */
  daily: number
  weekends: boolean
  /** Background work as a share of the Bot's own tokens. */
  jobs: Array<[string, number]>
}

const habits: Record<string, Habit> = {
  forge: {
    daily: 1_900_000,
    weekends: false,
    jobs: [
      ['compression', 0.07],
      ['background_review', 0.04],
      ['approval', 0.012],
      ['title_generation', 0.002]
    ]
  },
  atlas: {
    daily: 820_000,
    weekends: false,
    jobs: [
      ['compression', 0.05],
      ['vision', 0.03],
      ['session_search', 0.02],
      ['title_generation', 0.002]
    ]
  },
  ops: {
    daily: 380_000,
    weekends: true,
    jobs: [
      ['background_review', 0.05],
      ['compression', 0.03]
    ]
  },
  scribe: {
    daily: 260_000,
    weekends: false,
    jobs: [
      ['vision', 0.02],
      ['title_generation', 0.004]
    ]
  },
  tutor: { daily: 90_000, weekends: true, jobs: [['title_generation', 0.004]] },
  ledger: { daily: 110_000, weekends: false, jobs: [['compression', 0.02]] }
}

/** A steady 0…1 from the Bot and day, the same on every load (FNV-1a). */
export function noise(profile: string, day: number): number {
  let hash = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(`${profile}-${day}`)) {
    hash = ((hash ^ BigInt(byte)) * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return Number(hash % 1000n) / 1000
}

export function demoUsageReport(profile: string, days: number, now: number): UsageReport {
  const habit = habits[profile]
  if (!habit) return emptyReport()
  const today = startOfDay(now)
  const report = emptyReport()
  for (let back = 0; back < days; back++) {
    const day = new Date(today)
    day.setDate(day.getDate() - back)
    const weekend = day.getDay() === 0 || day.getDay() === 6
    if (!habit.weekends && weekend) continue
    // Today is only part-way through.
    const share = back === 0 ? 0.4 : 1
    const total = habit.daily * share * (0.45 + noise(profile, back))
    const written = Math.floor(total * 0.11)
    const tokens: Tokens = { fresh: Math.floor(total * 0.17), reused: Math.floor(total * 0.72), written, thinking: Math.floor((written * 2) / 5) }
    report.days.push({ date: day.getTime(), tokens })
    report.main = addTokens(report.main, tokens)
  }
  report.days.sort((a, b) => a.date - b.date)
  const main = tokenTotal(report.main)
  report.jobs = habit.jobs.map(([name, part]) => ({ name, tokens: Math.floor(main * part), calls: Math.max(1, Math.floor((main * part) / 9_000)) }))
  report.calls = Math.floor(main / 26_000)
  // Hermes's estimate at a typical price list: cached reading is a tenth of fresh.
  const dollars =
    (report.main.fresh * 3 + report.main.reused * 0.3 + report.main.written * 15) / 1_000_000 + report.jobs.reduce((sum, job) => sum + job.tokens, 0) / 1_000_000
  report.cost = reportIsEmpty(report) ? undefined : { amount: dollars, isEstimate: true }
  return report
}

/** The demo's catalog: an Anthropic login near its weekly limit. */
export function demoProviders(now: number): ModelProvider[] {
  return [
    {
      slug: 'anthropic',
      name: 'Anthropic',
      models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
      limits: [
        { label: 'Current session', usedPercent: 34, resetsAt: now + (2 * 3600 + 10 * 60) * 1000, scope: 'account' },
        { label: 'Current week', usedPercent: 91, resetsAt: now + (3 * 86_400 + 5 * 3600) * 1000, scope: 'account' },
        { label: 'Opus week', usedPercent: 62, resetsAt: now + (4 * 86_400 + 5 * 3600) * 1000, scope: 'model' }
      ]
    },
    { slug: 'openrouter', name: 'OpenRouter', models: ['x-ai/grok-5', 'deepseek/deepseek-v4'], limits: [] }
  ]
}
