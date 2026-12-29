/** The ⌥Space panel's window at 100%: its card, and room around it for the shadow (QuickPanel.tsx). */
const width = 720
const heights = { least: 80, most: 680 }

interface Area {
  x: number
  y: number
  width: number
  height: number
}

/**
 * The window for a card `card` tall. The page's pixels grow with the app's zoom and a window's don't,
 * so without `zoom` the card is cut off at the bottom. A card taller than its window scrolls.
 */
export function panelSize(card: number, zoom: number, room: number): { width: number; height: number } {
  const height = Math.min(heights.most, Math.max(heights.least, card)) * zoom
  return { width: Math.round(width * zoom), height: Math.ceil(Math.min(height, room)) }
}

/** Centred on the screen, a little above the middle, like Spotlight. */
export function panelBounds(card: number, zoom: number, area: Area): Area {
  const y = Math.round(area.y + area.height * 0.16)
  const size = panelSize(card, zoom, area.y + area.height - y)
  return { x: Math.round(area.x + (area.width - size.width) / 2), y, ...size }
}
