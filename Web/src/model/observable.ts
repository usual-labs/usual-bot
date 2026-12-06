import { useSyncExternalStore } from 'react'

/**
 * The web counterpart of Swift's `@Observable`: domain classes (ported from HermesKit) extend this
 * and call `changed()` after they mutate, and views read them through `useModel`. Keeping the
 * domain as plain classes keeps the port close to the Swift it comes from.
 */
export class Observable {
  private listeners = new Set<() => void>()
  private version = 0

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** A number that moves on every change, for `useSyncExternalStore`. */
  snapshot = (): number => this.version

  protected changed() {
    this.version++
    for (const listener of [...this.listeners]) listener()
  }
}

/** Re-renders when `model` changes; returns it for convenience. */
export function useModel<T extends Observable | null | undefined>(model: T): T {
  useSyncExternalStore(
    model ? model.subscribe : noopSubscribe,
    model ? model.snapshot : zero
  )
  return model
}

const noopSubscribe = () => () => undefined
const zero = () => 0
