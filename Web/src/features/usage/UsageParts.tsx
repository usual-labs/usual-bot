/**
 * What a Bot, or all of them, cost and a chart of how busy each day was, one plain bar a day without a
 * scale of tokens. Hermes doesn't always know the cost, and the tokens show then.
 */
import { useLayoutEffect, useRef, useState } from 'react'
import { tokens as tokenWords } from '@/model/chat/chatModel'
import type { UsagePeriod } from '@/model/usage/UsageOverview'
import { dailyUsage, reportTotal, tokenTotal, type UsageReport } from '@/model/usage/usageReport'

export const periodTitle = (period: UsagePeriod) => `${period} Days`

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

/** A Bot's share in the By Bot list: its cost, or its tokens where Hermes doesn't know that. */
export function usageAmount(report: UsageReport): string {
  return report.cost ? formatCost(report.cost.amount) : formatTokens(reportTotal(report))
}

export function UsageTotals({ report }: { report: UsageReport }) {
  return (
    <div className="flex items-start gap-4 py-1">
      {report.cost ? (
        <Stat label="Cost" value={formatCost(report.cost.amount)} note={report.cost.isEstimate ? 'Hermes’s estimate' : 'From the provider'} />
      ) : (
        <Stat label="Tokens" value={formatTokens(reportTotal(report))} />
      )}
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

/** One bar a day, for which days were busy. Background work has no days, so it isn't here. */
export function UsageChart({ report, period, today }: { report: UsageReport; period: UsagePeriod; today: number }) {
  const days = dailyUsage(report, period, today)
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(360)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.max(200, entry.contentRect.width)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const height = 180
  const axis = { bottom: 20, top: 6 }
  const plotHeight = height - axis.bottom - axis.top
  const baseline = axis.top + plotHeight
  const most = Math.max(1, ...days.map((day) => tokenTotal(day.tokens)))
  const slot = width / Math.max(days.length, 1)
  const barWidth = Math.min(24, Math.max(2, slot - 2))
  const label = (date: number, index: number) => {
    const day = new Date(date)
    if (period === 7) return day.toLocaleDateString(undefined, { weekday: 'short' })
    if (period === 30) return index % 7 === 0 ? day.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : null
    return day.getDate() === 1 ? day.toLocaleDateString(undefined, { month: 'short' }) : null
  }
  const busiest = days.reduce<(typeof days)[number] | null>((best, day) => (!best || tokenTotal(day.tokens) > tokenTotal(best.tokens) ? day : best), null)
  return (
    <div className="flex flex-col gap-2 py-1.5">
      <div ref={box} className="relative">
        <svg width={width} height={height} role="img" aria-label="Tokens per day" className="block overflow-visible">
          <line x1={0} x2={width} y1={baseline} y2={baseline} stroke="var(--border)" strokeWidth={1} />
          {days.map((day, index) => {
            const x = index * slot + (slot - barWidth) / 2
            const h = (tokenTotal(day.tokens) / most) * plotHeight
            const text = label(day.date, index)
            return (
              <g key={day.date}>
                <path d={barPath(x, baseline - h, barWidth, h, Math.min(4, barWidth / 2, h))} fill="var(--ink)" opacity={0.7} />
                {text && (
                  <text x={x + barWidth / 2} y={height - 5} textAnchor="middle" fontSize={10.5} fill="var(--secondary-ink)">
                    {text}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      </div>
      <table className="sr-only">
        <caption>Tokens per day</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Tokens</th>
          </tr>
        </thead>
        <tbody>
          {days
            .filter((day) => tokenTotal(day.tokens) > 0)
            .map((day) => (
              <tr key={day.date}>
                <th scope="row">{dayWords(day.date)}</th>
                <td>{formatTokens(tokenTotal(day.tokens))}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {busiest && tokenTotal(busiest.tokens) > 0 && <p className="text-[12px] text-secondary-ink">Busiest day: {dayWords(busiest.date)}.</p>}
    </div>
  )
}

/** A bar from the baseline, square at the bottom, rounded `r` at the top. */
function barPath(x: number, top: number, width: number, height: number, r: number): string {
  if (height <= 0) return ''
  const bottom = top + height
  return `M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} H${x + width - r} Q${x + width},${top} ${x + width},${top + r} V${bottom} Z`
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
