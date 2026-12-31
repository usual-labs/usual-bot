/** When its Bot writes a page again, the one before stays up until the new one is there, so nothing blinks. */
import { useEffect, useState } from 'react'

/** A page that waits for a slow site takes its place after this long all the same. */
const longestWaitMs = 4_000

export interface SwappedPage<Page> {
  page: Page
  /** The one that's running now, not the one it takes the place of. */
  isNewest: boolean
  /** The newest one hides until it's there. */
  isVisible: boolean
  /** It has drawn. */
  ready: () => void
}

/** The pages to draw for `now`, the newest last. Another `key` is another page. */
export function usePageSwap<Page extends { key: string }>(now: Page): Array<SwappedPage<Page>> {
  const [newest, setNewest] = useState(now)
  const [before, setBefore] = useState<Page | null>(null)
  const [ready, setReady] = useState<string | null>(null)
  if (newest.key !== now.key) {
    setBefore(ready === newest.key ? newest : before)
    setNewest(now)
  }
  const isReady = ready === now.key
  if (isReady && before) setBefore(null)
  const waits = !isReady && before !== null
  useEffect(() => {
    if (!waits) return
    const timer = setTimeout(() => setReady(now.key), longestWaitMs)
    return () => clearTimeout(timer)
  }, [waits, now.key])
  return [...(before && !isReady ? [before] : []), now].map((page) => ({ page, isNewest: page.key === now.key, isVisible: page.key !== now.key || !waits, ready: () => setReady(page.key) }))
}
