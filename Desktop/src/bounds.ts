/** Where the window opens: where it was, while that's still on a screen. */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export const defaultSize = { width: 1180, height: 780 }
export const minimumSize = { width: 720, height: 480 }

/** The saved place, if enough of it shows on one of `screens` (their work areas) to grab; else none. */
export function restoredBounds(saved: unknown, screens: Rect[], minimum: { width: number; height: number } = minimumSize): Rect | undefined {
  if (!saved || typeof saved !== 'object') return undefined
  const { x, y, width, height } = saved as Partial<Rect>
  if (![x, y, width, height].every((value) => typeof value === 'number' && Number.isFinite(value))) return undefined
  const rect = { x: x!, y: y!, width: Math.max(width!, minimum.width), height: Math.max(height!, minimum.height) }
  // The top 40 points hold the traffic lights and the place to drag it by.
  const visible = screens.some((screen) => {
    const left = Math.max(rect.x, screen.x)
    const right = Math.min(rect.x + rect.width, screen.x + screen.width)
    const top = Math.max(rect.y, screen.y)
    const bottom = Math.min(rect.y + 40, screen.y + screen.height)
    return right - left >= 100 && bottom - top >= 20
  })
  return visible ? rect : undefined
}
