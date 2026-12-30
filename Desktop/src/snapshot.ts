import type { Rectangle } from 'electron'

/** The part of a window its page asks a picture of (`DesktopSnapshotPart`), in the window's own points, and how wide to make it. `null` for the whole window. */
export function snapshotPart(raw: unknown, zoom: number): { area: Rectangle; wide: number } | null {
  const { x, y, width, height, wide } = (raw ?? {}) as Record<string, unknown>
  const numbers = [x, y, width, height, wide]
  if (!numbers.every((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0) || !width || !height || !wide) return null
  const scaled = (value: unknown) => Math.round((value as number) * zoom)
  return { area: { x: scaled(x), y: scaled(y), width: scaled(width), height: scaled(height) }, wide: Math.round(wide as number) }
}
