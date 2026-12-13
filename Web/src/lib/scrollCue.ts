/**
 * Says a scrolling box holds more than it shows: its edge fades where more is past it
 * (`.scroll-cue` in shell.css), as the Mac's lists and code blocks show a scroller. A box cut at a
 * row's middle, or a code line at its edge, read as all there was.
 */
import { type RefObject, useEffect } from 'react'

/** `true` when `[start, end]` of the scroll range is reached, give or take a pixel. */
export function scrollEdges(offset: number, size: number, content: number): { before: boolean; after: boolean } {
  return { before: offset > 1, after: offset + size < content - 1 }
}

/** Keeps `data-more-before` and `data-more-after` on `box` as it scrolls, resizes and its content changes. */
export function useScrollCue(box: RefObject<HTMLElement | null>, axis: 'x' | 'y' = 'y') {
  useEffect(() => {
    const element = box.current
    if (!element) return
    const update = () => {
      const edges =
        axis === 'x' ? scrollEdges(element.scrollLeft, element.clientWidth, element.scrollWidth) : scrollEdges(element.scrollTop, element.clientHeight, element.scrollHeight)
      element.toggleAttribute('data-more-before', edges.before)
      element.toggleAttribute('data-more-after', edges.after)
    }
    element.addEventListener('scroll', update, { passive: true })
    const resized = new ResizeObserver(update)
    resized.observe(element)
    const changed = new MutationObserver(update)
    changed.observe(element, { childList: true, subtree: true, characterData: true })
    update()
    return () => {
      element.removeEventListener('scroll', update)
      resized.disconnect()
      changed.disconnect()
    }
  }, [box, axis])
}
