/**
 * New screens without an install: the app asks our own Cloudflare Worker (`Services/app-updates`)
 * when it opens and when you come back to it, gets what's new behind what you're doing, and changes
 * over when you tap.
 */
import * as Updates from 'expo-updates'
import { useEffect } from 'react'
import { AppState } from 'react-native'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'

/** Off in a build that loads its screens from your Mac. */
const isOn = Updates.isEnabled && !__DEV__

async function look() {
  if (!isOn) return
  const ms = stopwatch()
  try {
    const { isAvailable } = await Updates.checkForUpdateAsync()
    watch('update.looked', { ms: ms(), found: isAvailable })
    if (!isAvailable) return
    await Updates.fetchUpdateAsync()
    watch('update.got', { ms: ms() })
  } catch (error) {
    // No network, or our server is out of reach: the next time you open the app tries again.
    watch('update.failed', { ms: ms(), words: safeWords(error) })
  }
}

/** Whether new screens are here and waiting, and what to call to change over. */
export function useNewScreens(): { isReady: boolean; use: () => void } {
  const { isUpdatePending } = Updates.useUpdates()
  useEffect(() => {
    void look()
    const listener = AppState.addEventListener('change', (state) => state === 'active' && void look())
    return () => listener.remove()
  }, [])
  return { isReady: isOn && isUpdatePending, use: () => void (watch('update.use'), Updates.reloadAsync()) }
}

/** Which screens these are, for telling whether a change has arrived. */
export function screensFrom(): string {
  if (!isOn) return 'Screens from this Mac'
  const { createdAt } = Updates
  return createdAt ? `Screens from ${createdAt.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Screens from the install'
}
