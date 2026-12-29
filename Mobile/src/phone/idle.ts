/** Stands in for `@/lib/idle`: how long since you last touched the app. `App` notes each touch. */
let lastTouch = Date.now()

export const noteTouch = () => {
  lastTouch = Date.now()
}

export const watchIdle = () => undefined

export const idleSeconds = (now = Date.now()) => Math.max(0, Math.floor((now - lastTouch) / 1000))
