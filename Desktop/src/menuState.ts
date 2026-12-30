/**
 * What the page last said its menu items can do (`DesktopMenuState`), checked before the menu is
 * built from it: it comes from the page, so anything that isn't the shape asked for is left out.
 */
import type { DesktopMenuChoice, DesktopMenuState } from '../../Web/shared/desktop.js'

/** Before a page has said anything: nothing in it can be done yet. */
export const quietMenu: DesktopMenuState = { on: [], ticked: [], labels: {}, chats: [], notifications: [], zoomsPage: true }

const text = (value: unknown): string | null => (typeof value === 'string' ? value.slice(0, 200) : null)
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.slice(0, 100).flatMap((item) => text(item) ?? []) : [])

function choices(value: unknown, depth = 0): DesktopMenuChoice[] {
  if (!Array.isArray(value) || depth > 2) return []
  return value.slice(0, 40).flatMap((item): DesktopMenuChoice[] => {
    if (typeof item !== 'object' || item === null) return []
    const { id, label, ticked, off, entries } = item as Record<string, unknown>
    return [
      {
        ...(text(id) !== null && { id: text(id)! }),
        ...(text(label) !== null && { label: text(label)! }),
        ...(typeof ticked === 'boolean' && { ticked }),
        ...(off === true && { off }),
        ...(Array.isArray(entries) && { entries: choices(entries, depth + 1) })
      }
    ]
  })
}

export function menuStateFrom(value: unknown): DesktopMenuState {
  if (typeof value !== 'object' || value === null) return quietMenu
  const said = value as Record<string, unknown>
  const labels = typeof said.labels === 'object' && said.labels !== null ? Object.entries(said.labels).flatMap(([id, label]) => (text(label) === null ? [] : [[id, text(label)!]])) : []
  return {
    on: texts(said.on),
    ticked: texts(said.ticked),
    labels: Object.fromEntries(labels) as Record<string, string>,
    // ⌘1 to ⌘9.
    chats: texts(said.chats).slice(0, 9),
    notifications: choices(said.notifications),
    zoomsPage: said.zoomsPage !== false
  }
}

/** ⌘W closes the tab while you work in a chat's side pane, and ⇧⌘W the window, as in a browser. Otherwise ⌘W closes the window. */
export const closesTab = (state: DesktopMenuState | null): boolean => state?.on.includes('closeTab') === true

/** Whether going from `before` to `after` needs the menu built again: Electron can turn an item on or off and tick it, but not rename it or give it another key. */
export function needsRebuild(before: DesktopMenuState, after: DesktopMenuState): boolean {
  const words = (state: DesktopMenuState) => JSON.stringify([state.labels, state.chats, state.notifications, closesTab(state)])
  return words(before) !== words(after)
}
