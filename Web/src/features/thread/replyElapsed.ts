import { useEffect, useState } from 'react'
import { shownSeconds, spokenSeconds } from '@/model/chat/replyTime'

/** Seconds between updates of the running reply's time. */
const pace = 5000

/**
 * How long the running reply has gone, after the working words: "· 25s". It moves on every few
 * seconds, not every second. The first few go unsaid: a time starting at 0 reads as a stalled clock.
 */
export function useReplyElapsed(since: number | null): { text: string; spoken: string } | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (since === null) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), pace)
    return () => clearInterval(timer)
  }, [since])
  if (since === null) return null
  const seconds = (now - since) / 1000
  return seconds >= pace / 1000 ? { text: `· ${shownSeconds(seconds)}`, spoken: spokenSeconds(seconds) } : null
}
