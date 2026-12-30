/** The plan-limit warnings you hid above a message box: each stays hidden until the next band, or its limit resets. */
import { useSyncExternalStore } from 'react'
import { local } from '@/lib/storage'
import { isUsedUp, type PlanLimitWarning } from '@/model/usage/planLimit'

const dismissedKey = 'dismissedPlanLimits'
const listeners = new Set<() => void>()

function dismissed(): string[] {
  const value = local.get(dismissedKey)
  return typeof value === 'string' ? value.split('\n').filter(Boolean) : []
}

/** The newest keys only: a key stops mattering once its limit resets. */
export function addingDismissed(key: string, keys: string[]): string[] {
  return [...keys.slice(-19), key]
}

export function dismissLimit(key: string) {
  local.set(dismissedKey, addingDismissed(key, dismissed()).join('\n'))
  for (const listener of listeners) listener()
}

function useDismissed(): string[] {
  const keys = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => local.get(dismissedKey) ?? ''
  )
  return String(keys).split('\n')
}

const isShown = (warning: PlanLimitWarning, hidden: string[]) => isUsedUp(warning.limit) || !hidden.includes(warning.dismissKey)

/** Whether `warning`'s strip shows: there is one, and ✕ hasn't hidden it. */
export function usePlanLimitShown(warning: PlanLimitWarning | null): boolean {
  const hidden = useDismissed()
  return warning !== null && isShown(warning, hidden)
}

/** Those of `all` that ✕ hasn't hidden. */
export function useShownLimits<Found extends { warning: PlanLimitWarning }>(all: Found[]): Found[] {
  const hidden = useDismissed()
  return all.filter(({ warning }) => isShown(warning, hidden))
}
