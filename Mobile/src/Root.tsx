/** The app, once it has begun (`moving/begin.ts`): iOS asks for its first screen before that. */
import { type ComponentType, useSyncExternalStore } from 'react'

let App: ComponentType | null = null
const waiting = new Set<() => void>()

export function show(app: ComponentType) {
  App = app
  for (const tell of waiting) tell()
}

const subscribe = (tell: () => void) => {
  waiting.add(tell)
  return () => void waiting.delete(tell)
}

export function Root() {
  const Shown = useSyncExternalStore(subscribe, () => App)
  return Shown && <Shown />
}
