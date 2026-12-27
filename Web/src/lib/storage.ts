/**
 * Per-browser preferences in localStorage. Every read and write survives a browser that refuses
 * storage (private windows, blocked site data): the app then just forgets between visits.
 */
const PREFIX = 'usualbot.'

export const local = {
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(PREFIX + key)
    } catch {
      return null
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) window.localStorage.removeItem(PREFIX + key)
      else window.localStorage.setItem(PREFIX + key, value)
    } catch {
      // Storage refused: keep going without it.
    }
  },
  getJSON<T>(key: string, fallback: T): T {
    const raw = local.get(key)
    if (raw === null) return fallback
    try {
      return JSON.parse(raw) as T
    } catch {
      return fallback
    }
  },
  setJSON(key: string, value: unknown) {
    local.set(key, value === undefined ? null : JSON.stringify(value))
  },
  /** Another page of Usual Bot in this browser changed `key`: a second tab, or a chat in a window of its own. Returns the way to stop. */
  onChange(key: string, heard: () => void): () => void {
    // The iPhone app has one page, and no such event.
    if (typeof window === 'undefined' || typeof StorageEvent === 'undefined') return () => undefined
    const listener = (event: StorageEvent) => {
      if (event.key === PREFIX + key || event.key === null) heard()
    }
    window.addEventListener('storage', listener)
    return () => window.removeEventListener('storage', listener)
  }
}
