/**
 * New screens without an install: the app asks our own Cloudflare Worker (`Services/app-updates`)
 * when it opens and when you come back to it, gets what's new behind what you're doing, and changes
 * over when you tap.
 */
import * as Updates from 'expo-updates'
import { useEffect } from 'react'
import { AppState } from 'react-native'

/** Off in a build that loads its screens from your Mac. */
const isOn = Updates.isEnabled && !__DEV__

async function look() {
  if (!isOn) return
  try {
    if ((await Updates.checkForUpdateAsync()).isAvailable) await Updates.fetchUpdateAsync()
  } catch (error) {
    // No network, or our server is out of reach: the next time you open the app tries again.
    console.info('[usual-bot] Couldn’t look for an update', error)
  }
}

/** Whether new screens are here and waiting, and what to call to change over. */
export function useNewScreens(): { isReady: boolean; use: () => void } {
  const { isUpdatePending } = Updates.useUpdates()
  useEffect(() => {
    void look()
    const watch = AppState.addEventListener('change', (state) => state === 'active' && void look())
    return () => watch.remove()
  }, [])
  return { isReady: isOn && isUpdatePending, use: () => void Updates.reloadAsync() }
}

/** Which screens these are, for telling whether a change has arrived. */
export function screensFrom(): string {
  if (!isOn) return 'Screens from this Mac'
  const { createdAt } = Updates
  return createdAt ? `Screens from ${createdAt.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Screens from the install'
}
