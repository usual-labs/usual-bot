/**
 * Which ends of a scroller have something under what floats there, for its `ScrollEdge`s: only those blur. A live
 * blur makes the whole window be drawn again with every frame of a spinner, and at rest a chat is at its end and a
 * list at its top. On the page rather than in React, as it changes while you scroll.
 */
import { type RefObject, useLayoutEffect } from 'react'

/** Kept in `data-under` on the `[data-edges]` around the scroller, which holds its edges too. */
export function watchEdges(scroller: HTMLElement): () => void {
  const holder = scroller.closest<HTMLElement>('[data-edges]')
  if (!holder) return () => undefined
  const look = () => {
    const { scrollTop, scrollHeight, clientHeight } = scroller
    const under = [scrollTop > 1 && 'top', scrollHeight - clientHeight - scrollTop > 1 && 'bottom'].filter(Boolean).join(' ')
    if (holder.dataset.under !== under) holder.dataset.under = under
  }
  const observer = new ResizeObserver(look)
  observer.observe(scroller)
  if (scroller.firstElementChild) observer.observe(scroller.firstElementChild)
  scroller.addEventListener('scroll', look, { passive: true })
  look()
  return () => {
    observer.disconnect()
    scroller.removeEventListener('scroll', look)
    delete holder.dataset.under
  }
}

export function useScrollEdges(scroller: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => (scroller.current ? watchEdges(scroller.current) : undefined), [scroller])
}
