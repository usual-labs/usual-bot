import { type RefObject, useEffect, useState } from 'react'

/** Whether `ref`'s element is at least `width` wide. `initially` until it's measured, before anything shows. */
export function useWide(ref: RefObject<HTMLElement | null>, width: number, initially: boolean): boolean {
  const [wide, setWide] = useState(initially)
  useEffect(() => {
    const element = ref.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => element.clientWidth > 0 && setWide(element.clientWidth >= width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref, width])
  return wide
}
