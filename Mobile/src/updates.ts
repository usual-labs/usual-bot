/**
 * New screens without an install: the app asks our own Cloudflare Worker (`Services/updates`)
 * when it opens and when you come back to it, gets what's new behind what you're doing, and asks to
 * change over (`UpdateScreen.tsx`). Put off, they're used the next time the app starts. What needs an install is
 * TestFlight's (`testFlight.ts`), and asked about in the same place.
 */
import * as Updates from 'expo-updates'
import { useEffect } from 'react'
import { AppState, Appearance, Image, Keyboard } from 'react-native'
import type { AppModel } from '@/model/AppModel'
import { noteUpdateUsed } from '@/model/checkup/updateWait'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { sayBetas } from './betas'
import { calls } from './call/current'
import { herPictures, herSize } from './Her'
import { navigation } from './navigation'
import { idleSeconds } from './phone/idle'
import { testFlight } from './testFlight'
import { type Theme, useTheme } from './theme'
import { hasFailedUpdate, noteWaiting, returnedTo } from './updateOutcome'
import { counting } from './versionCount'

/** Off in a build that loads its screens from your Mac. */
const isOn = Updates.isEnabled && !__DEV__

let isLooking = false
let looksAgain = false

/** Looks for new screens, as when the app opens. Asked again meanwhile, it looks once more after: betas may have been turned on. */
export async function look() {
  if (!isOn) return
  if (isLooking) {
    looksAgain = true
    return
  }
  isLooking = true
  const ms = stopwatch()
  try {
    await sayBetas()
    const found = await counting(() => Updates.checkForUpdateAsync())
    // `updatePreviouslyFailed`: it's there, and Expo won't try it on this phone again.
    watch('update.looked', { ms: ms(), found: found.isAvailable, why: 'reason' in found && found.reason !== Updates.UpdateCheckResultNotAvailableReason.NO_UPDATE_AVAILABLE_ON_SERVER ? found.reason : null })
    if (!found.isAvailable) return
    // Just after publishing, our server can answer the second question with the old screens: none came then.
    const { isNew, manifest } = await Updates.fetchUpdateAsync()
    watch('update.got', { ms: ms(), new: isNew })
    if (isNew && 'createdAt' in manifest) noteWaiting(manifest.id, manifest.createdAt)
  } catch (error) {
    // No network, or our server is out of reach: the next time you open the app tries again.
    watch('update.failed', { ms: ms(), words: safeWords(error) })
  } finally {
    isLooking = false
    if (looksAgain) {
      looksAgain = false
      void look()
    }
  }
}

/** The new screens that are here and waiting, by their ID; `null` without any. */
export function useNewScreens(): string | null {
  const { isUpdatePending, downloadedUpdate } = Updates.useUpdates()
  return isUpdatePending ? (downloadedUpdate?.updateId ?? 'new') : null
}

/** Whether what's waiting is the version from before, because the newest was stopped (`Services/updates`). */
export function useIsGoingBack(): boolean {
  return returnedTo(Updates.useUpdates().downloadedUpdate?.manifest) !== null
}

/** Not Now, until there are newer ones. */
let putOff: string | null = null

export function putOffUpdate(id: string | null) {
  watch('update.put_off')
  putOff = id
}

export const openUpdate = () => navigation.navigate('Update')

/** Long enough that it doesn't come up under a finger on its way to a chat. */
const stillSeconds = 2

/** New screens first: with both here, TestFlight's turn comes once those are in use, and you're asked one thing at a time. */
async function lookEverywhere() {
  if (!isOn) return
  await look()
  await testFlight.look()
}

/**
 * Looks for new screens, and asks about them while `isFree`: nothing else is on screen or being
 * typed. Going back from a stopped version doesn't ask: someone found it broken.
 */
export function useAskToUpdate(isFree: boolean) {
  const id = useNewScreens()
  const isGoingBack = useIsGoingBack()
  const { newer } = useModel(testFlight)
  const app = useApp()
  const theme = useTheme()
  useEffect(() => {
    void lookEverywhere()
    const listener = AppState.addEventListener('change', (state) => state === 'active' && void lookEverywhere())
    return () => listener.remove()
  }, [])
  useEffect(() => {
    const asks = id === null ? newer !== null && !testFlight.isPutOff : id !== putOff
    if (!asks || !isFree) return
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active' || calls.current || Keyboard.isVisible() || idleSeconds() < stillSeconds) return
      clearInterval(timer)
      if (isGoingBack) {
        // It can't now: the next start does.
        changeOver(app, theme).catch((error: unknown) => watch('problem.update', { words: safeWords(error) }))
        return
      }
      watch('update.asked')
      openUpdate()
    }, 500)
    return () => clearInterval(timer)
  }, [id, newer, isFree, isGoingBack, app, theme])
}

/** Starts the app again on the new screens, with a picture of her there meanwhile. Rejects when it can't. */
export async function changeOver(app: AppModel, theme: Theme) {
  watch('update.use')
  noteUpdateUsed(app)
  const uri = Image.resolveAssetSource(herPictures.parcel[Appearance.getColorScheme() === 'dark' ? 'dark' : 'light'])?.uri
  // Its size as it's to be shown: the picture's own is in pixels.
  await Updates.reloadAsync({ reloadScreenOptions: { backgroundColor: theme.pane, fade: true, image: { url: uri, width: herSize, height: herSize, scale: 1 }, imageResizeMode: 'contain', spinner: { enabled: false } } })
}

/** Which screens these are, for telling whether a change has arrived. */
export function screensFrom(): string {
  if (!isOn) return 'Screens from this Mac'
  const before = returnedTo(Updates.manifest)
  const createdAt = before ?? Updates.createdAt
  const from = createdAt ? `Screens from ${createdAt.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Screens from the install'
  if (before) return `${from}. A newer version had a problem, so this one came back.`
  return hasFailedUpdate() ? `${from}. A newer version didn’t start, so this one came back.` : from
}
