/**
 * Per-browser preferences in localStorage. Every read and write survives a browser that refuses
 * storage (private windows, blocked site data): the app then just forgets between visits.
 */
const PREFIX = 'usualbot.'

/** Who hears that a key changed elsewhere, by key, and who hears of everything set here. */
const elsewhere = new Map<string, Set<() => void>>()
const setHere = new Set<(key: string) => void>()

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
    for (const heard of [...setHere]) heard(key)
  },
  /** Another device set it (`model/settings/Synced.ts`): whoever shows it hears, as of another window's change. */
  adopt(key: string, value: string | null) {
    local.set(key, value)
    for (const heard of [...(elsewhere.get(key) ?? [])]) heard()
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
  /** Every key as this page sets it. Returns the way to stop. */
  onSet(heard: (key: string) => void): () => void {
    setHere.add(heard)
    return () => setHere.delete(heard)
  },
  /** Another device changed `key`, or another page of Usual Bot in this app: a second tab, or a chat in a window of its own. Returns the way to stop. */
  onChange(key: string, heard: () => void): () => void {
    let all = elsewhere.get(key)
    if (!all) elsewhere.set(key, (all = new Set()))
    all.add(heard)
    // The iPhone app has one page, and no such event.
    const hasPages = typeof window !== 'undefined' && typeof StorageEvent !== 'undefined'
    const listener = (event: StorageEvent) => {
      if (event.key === PREFIX + key || event.key === null) heard()
    }
    if (hasPages) window.addEventListener('storage', listener)
    return () => {
      all.delete(heard)
      if (hasPages) window.removeEventListener('storage', listener)
    }
  }
}
