/**
 * Port of HermesKit/Stores/Demo+Pictures.swift: Forge's chat yesterday, a screenshot you marked up
 * and Forge's three of the fixed page, so the picture viewer has a chat to step through. Drawn
 * here, so the demo needs no files.
 */
import { registerDemoFile } from '@/features/files/fileSource'
import type { HistoryMessage } from '@/model/chat/transcriptItem'

const markedPath = '/home/hermes/shared/search-phone-marked.png'
export const desktopPath = '/home/hermes/.hermes/profiles/forge/cache/screenshots/search-desktop.png'
export const tabletPath = '/home/hermes/.hermes/profiles/forge/cache/screenshots/search-tablet.png'
export const phonePath = '/home/hermes/.hermes/profiles/forge/cache/screenshots/search-phone.png'

export const picturesTurn: HistoryMessage[] = [
  {
    role: 'user',
    text: `The search page is off on a phone.\n\nNotes on search-phone-marked.png: 1: the Filter button is cut off; 2: the last result runs into the footer\n@image:${markedPath}`,
    reactions: []
  },
  { role: 'tool', name: 'write_file', context: 'web/search/results.css', reactions: [] },
  { role: 'tool', name: 'browser_screenshot', context: 'localhost:3000/search, 3 widths', reactions: [] },
  {
    role: 'assistant',
    text: `Fixed both: the filter row wraps on narrow screens, and the results leave room for the footer. Here it is at three widths.\nMEDIA:${desktopPath}\nMEDIA:${tabletPath}\nMEDIA:${phonePath}`,
    reactions: []
  }
]

/**
 * A search page: a bar, a search field, a filter button and result rows. Unfixed, the filter
 * button runs off the edge, the last row overlaps the footer, and two red rings mark them.
 */
async function page(width: number, height: number, fixed: boolean): Promise<Blob | null> {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return null
  const fill = (x: number, y: number, w: number, h: number, color: string, radius = 0) => {
    context.fillStyle = color
    context.beginPath()
    context.roundRect(x, y, w, h, radius)
    context.fill()
  }
  const accent = 'rgb(110, 122, 255)'
  fill(0, 0, width, height, 'rgb(250, 250, 252)')
  fill(0, 0, width, 64, accent)
  const margin = width * 0.06
  const filterWidth = 120
  const fieldWidth = fixed ? width - 2 * margin - filterWidth - 12 : width - 2 * margin
  fill(margin, 88, fieldWidth, 48, '#ffffff', 24)
  // Unfixed, the button starts past the field and runs off the screen.
  fill(fixed ? margin + fieldWidth + 12 : width - margin + 8, 88, filterWidth, 48, accent, 24)
  const footer = 72
  fill(0, height - footer, width, footer, 'rgb(219, 219, 219)')
  const rows = 6
  const rowHeight = (height - 160 - footer - (fixed ? 24 : -28)) / rows - 12
  for (let row = 0; row < rows; row++) {
    const y = 160 + row * (rowHeight + 12)
    fill(margin, y, width - 2 * margin, rowHeight, '#ffffff', 12)
    fill(margin + 16, y + 16, (width - 2 * margin) * 0.5, 14, 'rgb(77, 77, 77)', 7)
    fill(margin + 16, y + 40, (width - 2 * margin) * 0.75, 10, 'rgb(191, 191, 191)', 5)
  }
  if (!fixed) {
    context.strokeStyle = 'rgb(237, 51, 51)'
    context.lineWidth = 5
    const ring = (x: number, y: number, w: number, h: number) => {
      context.beginPath()
      context.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
      context.stroke()
    }
    ring(width - 70, 70, 84, 84)
    ring(width / 2 - 60, height - footer - 50, 120, 100)
  }
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}

registerDemoFile(markedPath, () => page(390, 844, false))
registerDemoFile(desktopPath, () => page(1280, 800, true))
registerDemoFile(tabletPath, () => page(640, 860, true))
registerDemoFile(phonePath, () => page(390, 844, true))
