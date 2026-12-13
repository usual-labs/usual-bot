/**
 * Port of UsualUI/Settings/UsageParts.swift: the totals, the chart of tokens per day and where
 * the tokens went, for every Bot or one. The Simple view leads with the cost, and its chart has one
 * bar a day, for which days were busy, without kinds or a scale of tokens.
 *
 * The chart is drawn here in SVG (the Mac uses Swift Charts). Its three colours are the Mac's,
 * checked for colour blindness in light and dark; the light green is under 3:1 against the page,
 * so every number is also in Where the tokens went below it and in a table for screen readers.
 */
import { useLayoutEffect, useRef, useState } from 'react'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { tokens as tokenWords } from '@/model/chat/chatModel'
import type { UsagePeriod } from '@/model/usage/UsageOverview'
import { dailyUsage, reportTotal, type Tokens, tokenTotal, type UsageReport } from '@/model/usage/usageReport'

/** The three kinds of tokens the Bot's own model handles, in the order they stack in the chart. */
export const usageKinds = [
  { id: 'written', title: 'Written', detail: 'Replies, tool calls and thinking.', color: 'var(--usage-written)' },
  { id: 'fresh', title: 'Sent new', detail: 'Your messages, tool results and anything sent for the first time.', color: 'var(--usage-fresh)' },
  {
    id: 'reused',
    title: 'Sent again',
    detail: 'The chat so far and the Bot’s instructions, sent again with each step. Providers charge less for it.',
    color: 'var(--usage-reused)'
  }
] as const satisfies ReadonlyArray<{ id: keyof Tokens; title: string; detail: string; color: string }>

export const periodTitle = (period: UsagePeriod) => `${period} Days`

/** Hermes's names for its side models' jobs (`auxiliary` tasks), in words. */
export function jobTitle(name: string): string {
  const titles: Record<string, string> = {
    compression: 'Shortening long chats',
    title_generation: 'Naming chats',
    vision: 'Looking at images',
    session_search: 'Searching past chats',
    web_extract: 'Reading web pages',
    approval: 'Checking commands before they run',
    background_review: 'Deciding what to remember',
    moa_reference: 'Asking other models',
    moa_aggregator: 'Combining other models’ answers',
    mcp: 'Requests from apps'
  }
  return titles[name] ?? name.replaceAll('_', ' ').replace(/\b\p{L}/gu, (letter) => letter.toUpperCase())
}

export const formatTokens = tokenWords

export function formatCost(amount: number): string {
  return amount.toLocaleString(undefined, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: amount < 1 ? 3 : 2 })
}

export const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0)

/** `12%`, or `<1%` for a sliver that isn't nothing. */
export function percent(fraction: number): string {
  if (fraction > 0 && fraction < 0.005) return '<1%'
  return fraction.toLocaleString(undefined, { style: 'percent', maximumFractionDigits: 0 })
}

/**
 * A Bot's share in the By Bot list: the cost alone in the Simple view, the tokens and cost in the
 * Advanced one, and the tokens wherever Hermes doesn't know the cost.
 */
export function usageAmount(report: UsageReport, advanced: boolean): string {
  const tokens = formatTokens(reportTotal(report))
  if (!report.cost) return tokens
  return advanced ? `${tokens} · ${formatCost(report.cost.amount)}` : formatCost(report.cost.amount)
}

/** Tokens, cost when Hermes knows it, and model calls, side by side. The Simple view: the cost, or the tokens when Hermes doesn't know it. */
export function UsageTotals({ report }: { report: UsageReport }) {
  const advanced = useChatPreferences().advancedView
  return (
    <div className="flex items-start gap-4 py-1">
      {(advanced || !report.cost) && <Stat label="Tokens" value={formatTokens(reportTotal(report))} />}
      {report.cost && <Stat label="Cost" value={formatCost(report.cost.amount)} note={report.cost.isEstimate ? 'Hermes’s estimate' : 'From the provider'} />}
      {advanced && <Stat label="Model calls" value={report.calls.toLocaleString()} />}
    </div>
  )
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="text-[12px] text-secondary-ink">{label}</span>
      <span className="text-[22px] font-semibold text-ink tabular-nums">{value}</span>
      {note && <span className="text-[11px] text-secondary-ink">{note}</span>}
    </div>
  )
}

const dayWords = (date: number) => new Date(date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

/** A round step for the axis: 1, 2 or 5 times a power of ten, giving about four lines. */
function niceStep(max: number): number {
  const rough = max / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  return [1, 2, 5, 10].map((factor) => factor * power).find((step) => step >= rough) ?? power * 10
}

/** The single bar of a day in the Simple view, which has no kinds. */
const plainBar = { id: 'total', color: 'var(--ink)' } as const

/**
 * Tokens per day, stacked by kind. Background work has no days, so it isn't here. The Simple view:
 * one bar a day, without the kinds, the scale or a tooltip of tokens.
 */
export function UsageChart({ report, period, today }: { report: UsageReport; period: UsagePeriod; today: number }) {
  const advanced = useChatPreferences().advancedView
  const days = dailyUsage(report, period, today)
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(360)
  const [hovered, setHovered] = useState<number | null>(null)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.max(200, entry.contentRect.width)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const height = 180
  const axis = { left: advanced ? 40 : 0, bottom: 20, top: 6 }
  const plotWidth = width - axis.left
  const plotHeight = height - axis.bottom - axis.top
  const most = Math.max(0, ...days.map((day) => tokenTotal(day.tokens)))
  const step = niceStep(Math.max(most, 1))
  const top = Math.max(step, Math.ceil(most / step) * step)
  const slot = plotWidth / Math.max(days.length, 1)
  const barWidth = Math.min(24, Math.max(2, slot - 2))
  const y = (value: number) => axis.top + plotHeight - (value / top) * plotHeight
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step)
  const label = (date: number, index: number) => {
    const day = new Date(date)
    if (period === 7) return day.toLocaleDateString(undefined, { weekday: 'short' })
    if (period === 30) return index % 7 === 0 ? day.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : null
    return day.getDate() === 1 ? day.toLocaleDateString(undefined, { month: 'short' }) : null
  }
  const busiest = days.reduce<(typeof days)[number] | null>((best, day) => (!best || tokenTotal(day.tokens) > tokenTotal(best.tokens) ? day : best), null)
  const shown = hovered === null ? null : days[hovered]
  return (
    <div className="flex flex-col gap-2 py-1.5">
      {advanced && (
        <ul className="flex flex-wrap gap-x-3.5 gap-y-1 text-[12px] text-secondary-ink" aria-hidden="true">
          {usageKinds.map((kind) => (
            <li key={kind.id} className="flex items-center gap-1.5">
              <span className="h-0.5 w-3 rounded-full" style={{ background: kind.color }} />
              {kind.title}
            </li>
          ))}
        </ul>
      )}
      <div ref={box} className="relative" onPointerLeave={() => setHovered(null)}>
        <svg width={width} height={height} role="img" aria-label="Tokens per day" className="block overflow-visible">
          {advanced
            ? ticks.map((tick) => (
                <g key={tick}>
                  <line x1={axis.left} x2={width} y1={y(tick)} y2={y(tick)} stroke="var(--border)" strokeWidth={1} />
                  <text x={axis.left - 6} y={y(tick)} dy="0.32em" textAnchor="end" fontSize={10.5} fill="var(--secondary-ink)">
                    {formatTokens(tick)}
                  </text>
                </g>
              ))
            : // The baseline alone: the Simple view has no scale of tokens.
              <line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke="var(--border)" strokeWidth={1} />}
          {days.map((day, index) => {
            const x = axis.left + index * slot + (slot - barWidth) / 2
            let base = 0
            const segments = advanced
              ? usageKinds.flatMap((kind) => {
                  const value = day.tokens[kind.id]
                  if (value <= 0) return []
                  const from = base
                  base += value
                  return [{ kind: kind as { id: string; color: string }, from, to: base }]
                })
              : tokenTotal(day.tokens) > 0
                ? [{ kind: plainBar as { id: string; color: string }, from: 0, to: tokenTotal(day.tokens) }]
                : []
            const text = label(day.date, index)
            return (
              <g key={day.date} opacity={!advanced ? 0.7 : hovered === null || hovered === index ? 1 : 0.55}>
                {segments.map(({ kind, from, to }, place) => {
                  const isTop = place === segments.length - 1
                  // A 2 px gap in the page's colour between segments; the top one gets a rounded end.
                  const y0 = y(from) - (place > 0 ? 1 : 0)
                  const y1 = y(to) + (isTop ? 0 : 1)
                  const h = Math.max(0, y0 - y1)
                  const r = isTop ? Math.min(4, barWidth / 2, h) : 0
                  return <path key={kind.id} d={barPath(x, y1, barWidth, h, r)} fill={kind.color} />
                })}
                {text && (
                  <text x={x + barWidth / 2} y={height - 5} textAnchor="middle" fontSize={10.5} fill="var(--secondary-ink)">
                    {text}
                  </text>
                )}
                {/* Bigger than the bar, for the pointer. */}
                <rect x={axis.left + index * slot} y={axis.top} width={slot} height={plotHeight} fill="transparent" onPointerEnter={() => setHovered(index)} />
              </g>
            )
          })}
        </svg>
        {shown && advanced && (
          <div
            className="pointer-events-none absolute top-0 z-10 min-w-40 rounded-lg border border-border bg-floating px-2.5 py-2 text-[12px] shadow-float"
            style={{ left: Math.min(Math.max(0, axis.left + (hovered ?? 0) * slot - 60), width - 170) }}
          >
            <p className="mb-1 text-secondary-ink">{dayWords(shown.date)}</p>
            {[...usageKinds].reverse().map((kind) => (
              <p key={kind.id} className="flex items-center gap-1.5 text-secondary-ink">
                <span className="h-0.5 w-2.5 rounded-full" style={{ background: kind.color }} />
                <strong className="font-semibold text-ink tabular-nums">{formatTokens(shown.tokens[kind.id])}</strong>
                {kind.title}
              </p>
            ))}
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>Tokens per day</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            {usageKinds.map((kind) => (
              <th key={kind.id} scope="col">
                {kind.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {days
            .filter((day) => tokenTotal(day.tokens) > 0)
            .map((day) => (
              <tr key={day.date}>
                <th scope="row">{dayWords(day.date)}</th>
                {usageKinds.map((kind) => (
                  <td key={kind.id}>{formatTokens(day.tokens[kind.id])}</td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
      {busiest && tokenTotal(busiest.tokens) > 0 && (
        <p className="text-[12px] text-secondary-ink">
          {advanced ? `Busiest day: ${dayWords(busiest.date)}, ${formatTokens(tokenTotal(busiest.tokens))} tokens.` : `Busiest day: ${dayWords(busiest.date)}.`}
        </p>
      )}
    </div>
  )
}

/** A bar from the baseline, square at the bottom, rounded `r` at the top. */
function barPath(x: number, top: number, width: number, height: number, r: number): string {
  if (height <= 0) return ''
  const bottom = top + height
  return `M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} H${x + width - r} Q${x + width},${top} ${x + width},${top + r} V${bottom} Z`
}

/** Where a report's tokens went, largest first: the Bot's own reading and writing, then each kind of background work. Also the chart's numbers as text. */
export function UsageBreakdown({ report }: { report: UsageReport }) {
  const total = reportTotal(report)
  const kinds = usageKinds.map((kind) => ({
    id: kind.id,
    title: kind.title,
    detail: kind.id === 'written' && report.main.thinking > 0 ? `${kind.detail} ${formatTokens(report.main.thinking)} of it was thinking.` : kind.detail,
    tokens: report.main[kind.id],
    color: kind.color
  }))
  const jobs = report.jobs.map((job) => ({ id: job.name, title: jobTitle(job.name), detail: null, tokens: job.tokens, color: 'var(--secondary-ink)' }))
  const rows = [...kinds, ...jobs].filter((row) => row.tokens > 0).sort((a, b) => b.tokens - a.tokens)
  return (
    <>
      {rows.map((row) => (
        <div key={row.id} className="flex flex-col gap-1.5 px-3.5 py-2.5">
          <div className="flex items-baseline gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[14px] text-ink">{row.title}</span>
              {row.detail && <span className="text-[12px] text-secondary-ink">{row.detail}</span>}
            </div>
            <span className="text-[13px] text-secondary-ink tabular-nums">
              {formatTokens(row.tokens)} · {percent(share(row.tokens, total))}
            </span>
          </div>
          <ShareBar fraction={share(row.tokens, total)} color={row.color} />
        </div>
      ))}
    </>
  )
}

/** A thin bar filled to `fraction`. */
export function ShareBar({ fraction, color }: { fraction: number; color: string }) {
  const filled = Math.min(Math.max(fraction, 0), 1)
  return (
    <span className="relative block h-1 w-full overflow-hidden rounded-full bg-selection" aria-hidden="true">
      <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `max(3px, ${filled * 100}%)`, background: color }} />
    </span>
  )
}
