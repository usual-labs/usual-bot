import { useEffect, useState } from 'react'

/** Draws again once a minute, so "5 minutes ago" and a mute's time left keep up. */
export function useMinutes() {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((value) => value + 1), 60_000)
    return () => clearInterval(timer)
  }, [])
}
