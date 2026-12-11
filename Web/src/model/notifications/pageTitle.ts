/**
 * The tab's title: the chat on screen (set by the shell's `routeSync`), led by the unread count and
 * by a Bot that needs you, so a tab in the background still says so. The web's half of the app
 * icon's badge (HermesKit/Push/AppBadge.swift); the Badging API does the icon where there is one.
 */
import { badgedTitle } from '@/model/notifications/alerts'

let base = 'Usual Bot'
let count = 0
let needsYou: string | null = null

/** "(2) Scribe needs you · Forge – Usual Bot": a Bot waiting on you first, then the chat on screen. */
export function composeTitle(title: string, unread: number, waiting: string | null): string {
  return badgedTitle(waiting ? `${waiting} needs you · ${title}` : title, unread)
}

function apply() {
  if (typeof document !== 'undefined') document.title = composeTitle(base, count, needsYou)
}

/** The title without the count: what the shell names the page. */
export function setPageTitle(title: string) {
  base = title
  apply()
}

/** The count and the Bot waiting on you (`null` for none), from the notifications. */
export function setTitleBadge(unread: number, waiting: string | null) {
  if (unread === count && waiting === needsYou) return
  count = unread
  needsYou = waiting
  apply()
}
