/** How wide a table's columns are: the SwiftUI app's rules for iPhone (`TableLayout`, `TableMeasures`), whose widths are the owner's own pick. */

export const gap = 16
/** In a reply a column narrows no further than this or its longest word, or its own widest line where that's less. */
export const narrowest = 90
/** Where it scrolls sideways, a column is no wider than this: one long cell wraps instead of running on. */
export const widest = 280

/** By column, in points: its widest line, and its longest word. Both with the gap after it. */
export interface Columns {
  lines: number[]
  words: number[]
}

/** From each cell's own `[line, word]`, row after row with the header first. `arrow`: room beside a column's name for how it's sorted. */
export function columnsOf(count: number, cells: readonly (readonly [number, number])[], arrow: number, between = gap): Columns {
  const columns: Columns = { lines: Array<number>(count).fill(0), words: Array<number>(count).fill(0) }
  cells.forEach(([line, word], index) => {
    const column = index % count
    const extra = (index < count ? arrow : 0) + (column === count - 1 ? 0 : between)
    // A hair over: text a fraction too wide for its box drops its last word to a line of its own.
    columns.lines[column] = Math.max(columns.lines[column]!, Math.ceil(line) + 1 + extra)
    columns.words[column] = Math.max(columns.words[column]!, Math.ceil(word) + 1 + extra)
  })
  return columns
}

const sum = (widths: readonly number[]) => widths.reduce((total, width) => total + width, 0)

/** Columns narrower than an even share of `room` keep their width; the rest split what's left, but none goes under its `least`. */
export function fitted(ideal: readonly number[], least: readonly number[], room: number): number[] {
  if (sum(ideal) <= room) return [...ideal]
  const widths = [...ideal]
  let open = ideal.map((_, column) => column)
  let left = room
  while (open.length > 0) {
    const share = left / open.length
    let settled = open.filter((column) => ideal[column]! <= share)
    if (settled.length === 0) {
      settled = open.filter((column) => least[column]! >= Math.floor(share))
      for (const column of settled) widths[column] = least[column]!
    }
    if (settled.length === 0) {
      for (const column of open) widths[column] = Math.floor(share)
      break
    }
    left -= sum(settled.map((column) => widths[column]!))
    open = open.filter((column) => !settled.includes(column))
  }
  return widths
}

/** The last column takes what's over. */
function filled(widths: number[], room: number): number[] {
  const over = room - sum(widths)
  if (over > 0 && widths.length > 0) widths[widths.length - 1]! += over
  return widths
}

/** In a reply: its own width where that fits, else its words wrap, else it scrolls sideways. */
export function replyWidths({ lines, words }: Columns, room: number): { widths: number[]; scrolls: boolean } {
  const least = lines.map((width, column) => Math.min(width, widest, Math.max(narrowest, words[column]!)))
  if (sum(least) > room) return { widths: lines.map((width) => Math.min(width, widest)), scrolls: true }
  return { widths: sum(lines) <= room ? [...lines] : filled(fitted(lines, least, room), room), scrolls: false }
}

/** Opened to read: across the whole screen, no column narrower than its longest word. */
export function openWidths({ lines, words }: Columns, room: number): { widths: number[]; scrolls: boolean } {
  const widths = filled(fitted(lines, lines.map((width, column) => Math.min(width, words[column]!)), room), room)
  return { widths, scrolls: sum(widths) > room + 0.5 }
}

/** It opens at the chat's size, or the largest under it at which every column's longest word is on the screen. */
export function openingZoom(home: number, room: number, columnsAt: (zoom: number) => Columns): number {
  for (let zoom = home; zoom > 0; zoom--) if (sum(columnsAt(zoom).words) <= room) return zoom
  return 0
}
