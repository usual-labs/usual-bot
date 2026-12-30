/**
 * The side pane as wide as you left it, one width for every chat, so the chat keeps its size as you go from
 * Bot to Bot. A window too small for it beside the chat has it over the chat instead.
 */
import { chatMinWidth, railWidth } from '@/features/sidebar/sidebarWidth'
import { local } from '@/lib/storage'
import { Observable } from '@/model/observable'

/** With the list and the chat, this fits a new window (1180 px). */
export const idealPaneWidth = 480
/** The least a profile's rows and a terminal are any use at. */
export const minPaneWidth = 390

const key = 'paneWidth'

/** The pane's width beside the chat with the list folded to its rail, or `null` when there's no room: then it covers the chat. */
export function shownPaneWidth(wanted: number, windowWidth: number): number | null {
  if (windowWidth === 0) return wanted
  const most = windowWidth - railWidth - chatMinWidth
  return most < minPaneWidth ? null : Math.min(Math.max(wanted, minPaneWidth), most)
}

class PaneWidth extends Observable {
  private kept: number | null = null

  get wanted(): number {
    if (this.kept === null) {
      const value = Number(local.get(key))
      this.kept = Number.isFinite(value) && value >= minPaneWidth ? value : idealPaneWidth
    }
    return this.kept
  }

  /** While you drag its edge; `keep` once you let go. */
  set(width: number) {
    this.kept = Math.round(width)
    this.changed()
  }

  keep() {
    local.set(key, String(this.wanted))
  }
}

export const paneWidth = new PaneWidth()
