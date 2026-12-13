/**
 * Port of HermesKit/Usage/UsageReport.swift.
 *
 * One Bot's token use over a period, from the gateway's `GET /api/analytics/usage`. Hermes counts
 * the Bot's own model per session (`daily`, `totals`) and the side models it calls on the side
 * (shortening chats, naming them, reading images…) only in `by_task`, so the two add up without
 * overlap. Every session is filed under the day it started.
 */
import { isObject } from '@/model/routines/routine'

export interface Tokens {
  /** Sent to the model for the first time: messages, tool results. */
  fresh: number
  /** Sent again from the provider's cache: the chat so far and the Bot's instructions. */
  reused: number
  written: number
  /** The part of `written` the model spent thinking. */
  thinking: number
}

export const noTokens = (): Tokens => ({ fresh: 0, reused: 0, written: 0, thinking: 0 })
export const tokenTotal = (tokens: Tokens) => tokens.fresh + tokens.reused + tokens.written
export const addTokens = (a: Tokens, b: Tokens): Tokens => ({
  fresh: a.fresh + b.fresh,
  reused: a.reused + b.reused,
  written: a.written + b.written,
  thinking: a.thinking + b.thinking
})

export interface UsageDay {
  /** The start of the day in this browser's time zone, in ms. */
  date: number
  tokens: Tokens
}

/** Work a side model did beside the chats, such as `compression` or `title_generation`. */
export interface BackgroundJob {
  name: string
  /** Read and written; Hermes doesn't split these out by day or by cache. */
  tokens: number
  calls: number
}

/** What it cost, when Hermes knows: the provider's bill, or else Hermes's estimate from its price list. Models without a price count as nothing. */
export interface UsageCost {
  amount: number
  isEstimate: boolean
}

export interface UsageReport {
  days: UsageDay[]
  /** The Bot's own model, in every session: chats, rooms, routines and helpers it starts. */
  main: Tokens
  jobs: BackgroundJob[]
  calls: number
  cost?: UsageCost
}

export const emptyReport = (): UsageReport => ({ days: [], main: noTokens(), jobs: [], calls: 0 })
export const reportTotal = (report: UsageReport) => tokenTotal(report.main) + report.jobs.reduce((sum, job) => sum + job.tokens, 0)
export const reportIsEmpty = (report: UsageReport) => reportTotal(report) === 0 && report.calls === 0

const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0)
const amount = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)

/** `2026-11-02`, the gateway's own calendar day, read as that day here. */
function dayStart(label: string): number | null {
  const parts = label.split('-').map(Number)
  if (parts.length !== 3 || parts.some((part) => !Number.isInteger(part))) return null
  return new Date(parts[0]!, parts[1]! - 1, parts[2]!).getTime()
}

/**
 * Reads the route's answer. Fields an older Hermes doesn't send (`by_task`, cache and thinking
 * counts) count as zero; `SUM` over no sessions arrives as `null`.
 */
export function parseUsageReport(json: unknown): UsageReport {
  if (!isObject(json) || !isObject(json.totals)) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
  const totals = json.totals
  const main: Tokens = { fresh: count(totals.total_input), reused: count(totals.total_cache_read), written: count(totals.total_output), thinking: count(totals.total_reasoning) }
  const days: UsageDay[] = []
  for (const row of Array.isArray(json.daily) ? json.daily : []) {
    if (!isObject(row) || typeof row.day !== 'string') continue
    const date = dayStart(row.day)
    if (date === null) continue
    days.push({
      date,
      tokens: { fresh: count(row.input_tokens), reused: count(row.cache_read_tokens), written: count(row.output_tokens), thinking: count(row.reasoning_tokens) }
    })
  }
  let jobCost = 0
  const jobs: BackgroundJob[] = []
  for (const row of Array.isArray(json.by_task) ? json.by_task : []) {
    if (!isObject(row) || typeof row.task !== 'string' || row.task === '') continue
    jobCost += amount(row.estimated_cost)
    jobs.push({ name: row.task, tokens: count(row.input_tokens) + count(row.output_tokens), calls: count(row.api_calls) })
  }
  const billed = amount(totals.total_actual_cost)
  const estimated = amount(totals.total_estimated_cost)
  const total = (billed > 0 ? billed : estimated) + jobCost
  return {
    days: days.sort((a, b) => a.date - b.date),
    main,
    jobs: jobs.sort((a, b) => b.tokens - a.tokens),
    calls: count(totals.total_api_calls),
    cost: total > 0 ? { amount: total, isEstimate: billed === 0 || jobCost > 0 } : undefined
  }
}

/** Several Bots' reports as one: days and background work added up by day and by name. */
export function combineReports(reports: UsageReport[]): UsageReport {
  const days = new Map<number, Tokens>()
  const jobs = new Map<string, BackgroundJob>()
  const result = emptyReport()
  for (const report of reports) {
    for (const day of report.days) days.set(day.date, addTokens(days.get(day.date) ?? noTokens(), day.tokens))
    for (const job of report.jobs) {
      const merged = jobs.get(job.name) ?? { name: job.name, tokens: 0, calls: 0 }
      jobs.set(job.name, { name: job.name, tokens: merged.tokens + job.tokens, calls: merged.calls + job.calls })
    }
    result.main = addTokens(result.main, report.main)
    result.calls += report.calls
    if (report.cost) {
      result.cost = { amount: (result.cost?.amount ?? 0) + report.cost.amount, isEstimate: (result.cost?.isEstimate ?? false) || report.cost.isEstimate }
    }
  }
  result.days = [...days].map(([date, tokens]) => ({ date, tokens })).sort((a, b) => a.date - b.date)
  result.jobs = [...jobs.values()].sort((a, b) => (b.tokens !== a.tokens ? b.tokens - a.tokens : a.name < b.name ? -1 : 1))
  return result
}

/** The start of `time`'s day here. */
export function startOfDay(time: number): number {
  const date = new Date(time)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

function addDays(time: number, days: number): number {
  const date = new Date(time)
  date.setDate(date.getDate() + days)
  return date.getTime()
}

/**
 * One entry for every day of the last `count` days up to `today`, with nothing used on days Hermes
 * didn't list. The window starts part-way through a day, so an earlier listed day stays.
 */
export function dailyUsage(report: UsageReport, last: number, today: number): UsageDay[] {
  const end = startOfDay(today)
  let day = addDays(end, -(Math.max(last, 1) - 1))
  const first = report.days[0]?.date
  if (first !== undefined && first < day) day = first
  const listed = new Map<number, Tokens>()
  for (const entry of report.days) listed.set(entry.date, addTokens(listed.get(entry.date) ?? noTokens(), entry.tokens))
  const filled: UsageDay[] = []
  while (day <= end) {
    filled.push({ date: day, tokens: listed.get(day) ?? noTokens() })
    day = addDays(day, 1)
  }
  return filled
}
