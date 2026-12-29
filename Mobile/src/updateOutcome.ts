/**
 * Whether the new screens that came are the ones that started. When they fail before anything is on
 * screen, Expo starts the ones from before without a word. So the ID is kept as they come, and
 * compared at the next start. It's a line in the log and in Settings, and one more in our server's total
 * (`versionCount.ts`).
 */
import * as Updates from 'expo-updates'
import { safeWords, watch } from '@/model/watch/watch'
import { noteDidNotStart } from './versionCount'

const waitingKey = 'usual-bot.update-waiting'
const failedKey = 'usual-bot.update-failed'
/** Enough of the ID to find it in what was published. */
const short = (id: string | null) => id?.slice(0, 8) ?? 'installed'

interface Waiting {
  id: string
  /** When it was published, and for which native build. */
  at: string
  build: string | null
}

const read = (key: string): Waiting | null => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as Waiting | null
  } catch {
    return null
  }
}

/** New screens are on the phone: the next start uses them. */
export function noteWaiting(id: string, at: string) {
  localStorage.setItem(waitingKey, JSON.stringify({ id, at, build: Updates.runtimeVersion } satisfies Waiting))
}

/** When the screens in `manifest` were first published, if they're a way back from a stopped version. */
export function returnedTo(manifest: object | undefined): Date | null {
  const { extra } = (manifest ?? {}) as { extra?: { returnsTo?: { createdAt?: unknown } } }
  const at = extra?.returnsTo?.createdAt
  return typeof at === 'string' ? new Date(at) : null
}

/** At each start, once the log is on. */
export function noteStarted() {
  const { updateId, createdAt, isEmergencyLaunch, launchDuration } = Updates
  watch('update.start', { screens: Updates.isEmbeddedLaunch ? 'installed' : short(updateId), ms: launchDuration, back: returnedTo(Updates.manifest) ? true : null })
  const waiting = read(waitingKey)
  if (isEmergencyLaunch) watch('problem.update_emergency', { words: safeWords(Updates.emergencyLaunchReason ?? '') })
  if (!waiting) return
  localStorage.removeItem(waitingKey)
  // Installed since, or something newer still: nobody is waiting for it any more.
  const isPast = waiting.build !== Updates.runtimeVersion || (createdAt !== null && createdAt.getTime() > Date.parse(waiting.at))
  if (waiting.id === updateId || isPast) {
    localStorage.removeItem(failedKey)
    if (!isPast) watch('update.worked', { screens: short(updateId) })
    return
  }
  localStorage.setItem(failedKey, JSON.stringify(waiting))
  noteDidNotStart(waiting.id)
  watch('problem.update_failed', { screens: short(waiting.id), instead: short(updateId) })
  void sayWhy()
}

/** What Expo wrote down as it went wrong. */
async function sayWhy() {
  try {
    const entries = await Updates.readLogEntriesAsync(10 * 60_000)
    for (const { code, message } of entries.filter(({ level }) => level === 'error' || level === 'fatal').slice(-3)) watch('problem.update_why', { code, words: safeWords(message) })
  } catch (error) {
    watch('problem.update_why', { words: safeWords(error) })
  }
}

/** A newer version came and didn't start, and nothing newer has since. */
export function hasFailedUpdate(): boolean {
  const failed = read(failedKey)
  return failed !== null && failed.build === Updates.runtimeVersion
}
