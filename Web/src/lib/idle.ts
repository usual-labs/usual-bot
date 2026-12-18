/**
 * How long since you last used this page, for `client.activity`'s `idle_seconds`. The Mac reports
 * the whole system's idle time (`UserIdle`); a page only sees its own input, so it says
 * `basis: 'page'` with it.
 */
let lastInput = Date.now()
let watching = false

const noteInput = () => {
  lastInput = Date.now()
}

/** Starts listening for input once; safe to call often. */
export function watchIdle() {
  if (watching || typeof window === 'undefined') return
  watching = true
  for (const name of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) {
    window.addEventListener(name, noteInput, { passive: true, capture: true })
  }
}

export function idleSeconds(now = Date.now()): number {
  return Math.max(0, Math.floor((now - lastInput) / 1000))
}
