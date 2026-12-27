/**
 * Port of the sidebar's widths in UsualUI/RootView.swift (`ContactsSplitView`): the list as wide as
 * you left it, from the rail's 88 px to 380 px, folding to the rail when the window leaves the chat
 * too little room. The width is this browser's own.
 */
import { local } from '@/lib/storage'

/** The rail: room around its avatars. */
export const railWidth = 88
/** Narrower than this, the list's names and previews don't fit. */
export const minListWidth = 220
export const fullWidth = 280
export const maxWidth = 380
/** The chat keeps at least this much; a narrower window folds the list to the rail. */
export const chatMinWidth = 360

const key = 'sidebarWidth'

export function storedWidth(): number {
  const value = Number(local.get(key))
  return Number.isFinite(value) && value > 0 ? value : fullWidth
}

export function storeWidth(width: number) {
  local.set(key, String(Math.round(width)))
}

/** The width you chose: the rail when you left it narrower than a list fits. */
export function wantedWidth(stored: number, dragging: number | null): number {
  if (dragging !== null) return dragging
  return stored < minListWidth ? railWidth : Math.min(stored, maxWidth)
}

/** Whether the window leaves the chat its least width beside a list `list` wide and a side panel. */
export function fits(windowWidth: number, list: number, panel: number): boolean {
  return windowWidth === 0 || windowWidth - list - panel >= chatMinWidth
}

/** The sidebar header's buttons, and the room right of them (Sidebar.tsx). */
const headerButtons = 148

/**
 * The width the sidebar shows at: the wanted one, or the rail when the window is too narrow for it.
 * In Usual Bot Desktop a list is also wide enough that its header's buttons clear the traffic
 * lights, which cover `lights` of the left at small zooms.
 */
export function shownWidth(stored: number, dragging: number | null, windowWidth: number, panel: number, lights = 0): number {
  const chosen = wantedWidth(stored, dragging)
  const wanted = dragging === null && !isRail(chosen) ? Math.max(chosen, Math.min(lights + headerButtons, maxWidth)) : chosen
  return dragging === null && !fits(windowWidth, wanted, panel) ? railWidth : wanted
}

export function isRail(width: number): boolean {
  return width < minListWidth
}

/** A drag in progress, kept between the rail and the widest list. */
export function dragged(start: number, delta: number): number {
  return Math.min(Math.max(start + delta, railWidth), maxWidth)
}

/**
 * Where a drag settles. Let go narrower than a list fits and it settles on the rail; pull the rail
 * out far enough and it opens to the full list.
 */
export function settledWidth(released: number, start: number): number {
  if (released >= minListWidth) return released
  const fromRail = start < minListWidth
  return fromRail && released > railWidth + 30 ? fullWidth : railWidth
}

/** Collapse or Expand Sidebar (⌃⌘S). */
export function toggledWidth(currentlyRail: boolean): number {
  return currentlyRail ? fullWidth : railWidth
}
