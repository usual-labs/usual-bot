/**
 * What a problem report takes from the phone's own log (`watch/recorder.ts`): what went wrong in the
 * last minutes and when the app froze or started. The event and its numbers only: a report can end
 * up on GitHub, and a failure's words may hold something `safeWords` missed.
 */
import { onWatch, type WatchLine } from '@/model/watch/watch'

const limit = 200
const kept: WatchLine[] = []
const isKept = (event: string) => /^(hang|(problem|code|app|update)\.[a-z_]+)$/.test(event)

onWatch((line) => {
  if (!isKept(line.event)) return
  kept.push(line)
  if (kept.length > limit) kept.shift()
})

const two = (number: number) => String(number).padStart(2, '0')

export function phoneEvents(minutes: number, now = Date.now()): string[] {
  return kept
    .filter((line) => now - line.at <= minutes * 60_000 && line.at <= now)
    .map(({ at, event, fields }) => {
      const seconds = Math.round((now - at) / 1000)
      const numbers = Object.entries(fields).flatMap(([key, value]) => (typeof value === 'number' ? [`${key}=${Math.round(value)}`] : typeof value === 'boolean' ? [`${key}=${value ? 1 : 0}`] : []))
      return [`-${two(Math.floor(seconds / 60))}:${two(seconds % 60)}`, event, ...numbers].join(' ')
    })
}
