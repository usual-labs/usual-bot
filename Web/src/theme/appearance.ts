import { useSyncExternalStore } from 'react'
import { desktop } from '@/lib/desktop'
import { local } from '@/lib/storage'

/** Appearance is a per-browser choice (Settings › Appearance), like the Mac's. */
export type Appearance = 'system' | 'light' | 'dark'

const KEY = 'appearance'
const media = typeof window === 'undefined' ? null : window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

export function appearance(): Appearance {
  const value = local.get(KEY)
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function isDark(choice = appearance()): boolean {
  return choice === 'dark' || (choice === 'system' && !!media?.matches)
}

export function setAppearance(choice: Appearance) {
  local.set(KEY, choice === 'system' ? null : choice)
  apply()
}

/** Puts `.dark` on <html> and the matching theme colour on the browser's chrome. */
export function apply() {
  const dark = isDark()
  document.documentElement.classList.toggle('dark', dark)
  // The window's colour from the tokens in styles.css, read once `.dark` is on or off.
  const windowColour = getComputedStyle(document.documentElement).getPropertyValue('--window').trim()
  if (windowColour) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', windowColour)
  // Usual Bot Desktop's own parts (menus, the title bar's lights) follow the same choice.
  desktop?.setAppearance(appearance())
  listeners.forEach((listener) => listener())
}

media?.addEventListener('change', apply)

export function useResolvedAppearance(): 'light' | 'dark' {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => (isDark() ? 'dark' : 'light')
  )
}
