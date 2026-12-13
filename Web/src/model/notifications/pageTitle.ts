/**
 * The tab's title: the chat on screen (set by the shell's `routeSync`), led by the count and by
 * what waits on you, so a tab in the background still says so. The web's half of the app
 * icon's badge (HermesKit/Push/AppBadge.swift); the Badging API does the icon where there is one.
 */
import { badgedTitle } from '@/model/notifications/alerts'

let base = 'Usual Bot'
let count = 0
let lead: string | null = null

/** "(2) Scribe needs you · Forge – Usual Bot" or "(4) 3 waiting on you · …": what waits on you first (`waitingLead`), then the chat on screen. */
export function composeTitle(title: string, count: number, waiting: string | null): string {
  return badgedTitle(waiting ? `${waiting} · ${title}` : title, count)
}

function apply() {
  if (typeof document !== 'undefined') document.title = composeTitle(base, count, lead)
}

/** The title without the count: what the shell names the page. */
export function setPageTitle(title: string) {
  base = title
  apply()
}

/** The count and what waits on you (`null` for nothing), from the notifications. */
export function setTitleBadge(total: number, waiting: string | null) {
  if (total === count && waiting === lead) return
  count = total
  lead = waiting
  apply()
}
