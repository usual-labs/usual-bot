import type { DesktopOwnWindow } from '../../Web/shared/desktopTrials.js'
import { type Rect, restoredBounds } from './bounds.js'

interface Size {
  width: number
  height: number
}

/** Each opens at its size in the Mac app (App/UsualBotApp.swift), and a chat gets no smaller than the message box and a few lines. */
export const ownWindowSizes: Record<DesktopOwnWindow, { opens: Size; minimum: Size }> = {
  chat: { opens: { width: 620, height: 760 }, minimum: { width: 420, height: 360 } },
  computer: { opens: { width: 1000, height: 680 }, minimum: { width: 480, height: 360 } },
  browser: { opens: { width: 1440, height: 880 }, minimum: { width: 480, height: 360 } }
}

export interface OwnWindow {
  kind: DesktopOwnWindow
  path: string
}

export interface SavedChat {
  path: string
  bounds: Rect
}

/**
 * What an address of the page's shows in a window of its own: a chat or room
 * (`/g/<gateway>/c/<chat>`, without the message it may name), or a Bot's computer or browser
 * (`…/computer`). `null` for anything else.
 */
export function ownWindowOf(address: string): OwnWindow | null {
  try {
    const { pathname } = new URL(address, 'http://page')
    const screen = /^\/g\/[^/]+\/c\/[^/]+\/(computer|browser)$/.exec(pathname)
    if (screen) return { kind: screen[1] as DesktopOwnWindow, path: pathname }
    const chat = /^\/g\/[^/]+\/[cr]\/[^/]+/.exec(pathname)?.[0]
    return chat ? { kind: 'chat', path: chat } : null
  } catch {
    return null
  }
}

/** Where a window opens: a little below and right of the one it came from, all of it on that one's screen. */
export function placedBeside(from: Rect, size: Size, area: Rect): Rect {
  const width = Math.min(size.width, area.width)
  const height = Math.min(size.height, area.height)
  const within = (wanted: number, start: number, room: number) => Math.min(Math.max(wanted, start), start + room)
  return { x: within(from.x + 60, area.x, area.width - width), y: within(from.y + 60, area.y, area.height - height), width, height }
}

/** What was in windows of their own when the app quit, each where it was; one whose screen is gone opens where macOS puts it. */
export function savedChats(value: unknown, screens: Rect[]): Array<OwnWindow & { bounds: Rect | undefined }> {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  return value.slice(0, 20).flatMap((item: Partial<SavedChat> | null) => {
    const own = typeof item?.path === 'string' ? ownWindowOf(item.path) : null
    if (own === null || seen.has(own.path)) return []
    seen.add(own.path)
    return [{ ...own, bounds: restoredBounds(item?.bounds, screens, ownWindowSizes[own.kind].minimum) }]
  })
}
