/**
 * Port of UsualUI's `onInSight`: whether a view is on screen, for work that runs only while it is
 * (a diagram's frame, a pull request's lookup). The transcript also unmounts rows far off screen.
 */
import { type RefObject, useEffect, useState } from 'react'

export function useInSight(ref: RefObject<Element | null>, margin = '200px'): boolean {
  const [inSight, setInSight] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    // Without an observer (tests, very old browsers), it counts as on screen.
    if (typeof IntersectionObserver !== 'function') {
      setInSight(true)
      return
    }
    const observer = new IntersectionObserver((entries) => setInSight(entries.some((entry) => entry.isIntersecting)), { rootMargin: margin })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref, margin])
  return inSight
}
