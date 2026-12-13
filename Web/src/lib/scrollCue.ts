/**
 * Says a scrolling box holds more than it shows: a fade over its edge where more is past it, as the
 * Mac's lists and code blocks show a scroller. A box cut at a row's middle, or a code line at its
 * edge, read as all there was.
 *
 * The fade is drawn over the box by its frame (`.scroll-cue-x` or `.scroll-cue-y` in shell.css, in
 * the colour `--cue-bg`), not by masking the box, which would also cut off its focus ring.
 */
import { type RefObject, useEffect } from 'react'

/** Whether there's more before and after what shows, give or take a pixel. */
export function scrollEdges(offset: number, size: number, content: number): { before: boolean; after: boolean } {
  return { before: offset > 1, after: offset + size < content - 1 }
}

/**
 * Keeps `data-more-before` and `data-more-after` on the frame around `box` (its parent) as it
 * scrolls, resizes and its content changes.
 */
export function useScrollCue(box: RefObject<HTMLElement | null>, axis: 'x' | 'y' = 'y') {
  useEffect(() => {
    const element = box.current
    const frame = element?.parentElement
    if (!element || !frame) return
    const update = () => {
      const edges =
        axis === 'x' ? scrollEdges(element.scrollLeft, element.clientWidth, element.scrollWidth) : scrollEdges(element.scrollTop, element.clientHeight, element.scrollHeight)
      frame.toggleAttribute('data-more-before', edges.before)
      frame.toggleAttribute('data-more-after', edges.after)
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
      frame.removeAttribute('data-more-before')
      frame.removeAttribute('data-more-after')
    }
  }, [box, axis])
}
