import { useEffect, useState } from 'react'

/** Whether `ms` have gone by since `since` (ms), for what shows only once something takes a while. */
export function usePassed(since: number | null, ms: number): boolean {
  const [passed, setPassed] = useState<number | null>(null)
  useEffect(() => {
    if (since === null) return
    const timer = setTimeout(() => setPassed(since), Math.max(since + ms - Date.now(), 0))
    return () => clearTimeout(timer)
  }, [since, ms])
  return since !== null && passed === since
}
