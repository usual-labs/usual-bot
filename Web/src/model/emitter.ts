/**
 * Named callbacks, the web counterpart of the Swift models' closure properties (`agentAlerted`,
 * `alertWithdrawn`, `alertsCleared`…), so more than one part of the page can listen.
 */
export class Emitter<Events extends object> {
  private listeners = new Map<keyof Events, Set<(value: never) => void>>()

  /** Listens for `name`; returns the way to stop. */
  on<Name extends keyof Events>(name: Name, listener: (value: Events[Name]) => void): () => void {
    let set = this.listeners.get(name)
    if (!set) this.listeners.set(name, (set = new Set()))
    set.add(listener as (value: never) => void)
    return () => set.delete(listener as (value: never) => void)
  }

  emit<Name extends keyof Events>(name: Name, value: Events[Name]) {
    for (const listener of [...(this.listeners.get(name) ?? [])]) {
      try {
        ;(listener as (value: Events[Name]) => void)(value)
      } catch (error) {
        console.error('[usual-bot] A listener failed', error)
      }
    }
  }

  clear() {
    this.listeners.clear()
  }
}
