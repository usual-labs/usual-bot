/** The Inbox by day, a routine's results of one day as one row, so an hourly routine doesn't fill it. */
import type { InboxResult } from '@/model/routines/inbox'

export interface InboxDay {
  /** Its midnight on the device's clock. */
  start: number
  /** Each routine's results that day, newest first, and never empty. */
  rows: InboxResult[][]
}

/** `results` newest first, as the Inbox keeps them. */
export function inboxDays(results: InboxResult[]): InboxDay[] {
  const days = new Map<number, Map<string, InboxResult[]>>()
  for (const result of results) {
    const start = new Date(result.delivered).setHours(0, 0, 0, 0)
    const rows = days.get(start) ?? new Map<string, InboxResult[]>()
    days.set(start, rows)
    // A result without its routine's ID goes by name.
    const key = `${result.profile}\n${result.routineId || result.routineName}`
    rows.set(key, [...(rows.get(key) ?? []), result])
  }
  return [...days].map(([start, rows]) => ({ start, rows: [...rows.values()] }))
}
