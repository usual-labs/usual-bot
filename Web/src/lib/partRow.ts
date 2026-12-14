/**
 * A list that holds more than fits ends partway through a row, so its edge's fade (`useScrollCue`)
 * has a row to fade and reads as "more". Cut at a row's gap, the fade fell on empty padding and the
 * list read as all there was. A list that fits keeps its whole rows.
 */
import { type RefObject, useLayoutEffect } from 'react'

/**
 * The box's height that cuts a row through its middle, no taller than `limit`: the lowest middle of
 * a row that fits. `null` when everything fits in `limit`, or no row's middle does.
 */
export function partRowHeight(rows: ReadonlyArray<{ top: number; bottom: number }>, limit: number, contentHeight: number): number | null {
  if (contentHeight <= limit) return null
  let best: number | null = null
  for (const row of rows) {
    const middle = Math.round((row.top + row.bottom) / 2)
    if (middle > 0 && middle <= limit && (best === null || middle > best)) best = middle
  }
  return best
}

/** Keeps `box`'s max height at `partRowHeight` of its `rows` (a selector) as they change; `limit` null leaves it alone. */
export function useEndOnPartRow(box: RefObject<HTMLElement | null>, rows: string, limit: number | null) {
  // Before the page is drawn, so a long list never shows at its full height first.
  useLayoutEffect(() => {
    const element = box.current
    if (!element || limit === null) return
    const fit = () => {
      const box = element.getBoundingClientRect()
      // A dialog opening zooms in: measured mid-way, its rows are smaller than they'll be.
      const scale = element.offsetHeight > 0 ? box.height / element.offsetHeight : 1
      const found = [...element.querySelectorAll<HTMLElement>(rows)].map((row) => {
        const rect = row.getBoundingClientRect()
        return { top: (rect.top - box.top) / scale + element.scrollTop, bottom: (rect.bottom - box.top) / scale + element.scrollTop }
      })
      const height = partRowHeight(found, limit, element.scrollHeight)
      const next = `${height ?? limit}px`
      if (element.style.maxHeight !== next) element.style.maxHeight = next
    }
    const changed = new MutationObserver(fit)
    changed.observe(element, { childList: true, subtree: true, characterData: true })
    const resized = new ResizeObserver(fit)
    resized.observe(element)
    fit()
    return () => {
      changed.disconnect()
      resized.disconnect()
      element.style.maxHeight = ''
    }
  }, [box, rows, limit])
}
