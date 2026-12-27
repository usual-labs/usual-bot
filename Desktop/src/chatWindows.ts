import { type Rect, restoredBounds } from './bounds.js'

/** The Mac app's chat windows open at this size, and get no smaller than the message box and a few lines. */
export const chatSize = { width: 620, height: 760 }
export const chatMinimum = { width: 420, height: 360 }

export interface SavedChat {
  path: string
  bounds: Rect
}

/** The chat or room an address of the page's shows: `/g/<gateway>/c/<chat>`, without the message or the Bot's screen it may name after it. `null` for anything else. */
export function chatOf(address: string): string | null {
  try {
    return /^\/g\/[^/]+\/[cr]\/[^/]+/.exec(new URL(address, 'http://page').pathname)?.[0] ?? null
  } catch {
    return null
  }
}

/** The chats that were in windows of their own when the app quit, each where it was; one whose screen is gone opens where macOS puts it. */
export function savedChats(value: unknown, screens: Rect[]): Array<{ path: string; bounds: Rect | undefined }> {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  return value.slice(0, 20).flatMap((item: Partial<SavedChat> | null) => {
    const path = typeof item?.path === 'string' ? chatOf(item.path) : null
    if (path === null || seen.has(path)) return []
    seen.add(path)
    return [{ path, bounds: restoredBounds(item?.bounds, screens, chatMinimum) }]
  })
}
