import type { DesktopTitleBar } from '../../Web/shared/desktop.js'

/**
 * The traffic lights at every zoom step. The page's top row (the sidebar's 54 px header) grows and
 * shrinks with the zoom, and the lights don't: so they move down to stay on the row's centre, and
 * the page is told how much of its top left they cover, in its own pixels, to keep clear of them.
 */
const left = 20
/** The three lights, close to minimise to zoom, as macOS draws them, in window points. */
const lights = { width: 62, height: 14 }
/** The sidebar's top row in the page's pixels (`h-[54px]` in Web/src/features/sidebar/Sidebar.tsx). */
const rowHeight = 54
/** Room kept between the lights and what's beside or under them. */
const gap = 8

export function lightsPosition(zoom: number): { x: number; y: number } {
  return { x: left, y: Math.round((rowHeight * zoom) / 2 - lights.height / 2) }
}

export function titleBarRoom(zoom: number): DesktopTitleBar {
  const { x, y } = lightsPosition(zoom)
  return { left: Math.ceil((x + lights.width + gap) / zoom), top: Math.ceil((y + lights.height + gap / 2) / zoom) }
}
