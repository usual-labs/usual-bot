/**
 * How many iPhones are on each version, for the page that can stop one (`Services/app-updates`). An
 * update check says which version is running anyway, as our server has to know what's newer. The first
 * check of a day also says it's the first, so one phone is one in that day's total. There's no ID in it,
 * and our server keeps the total and nothing about the phone.
 */
import * as Updates from 'expo-updates'

const countedKey = 'usual-bot.version-counted'
const failedKey = 'usual-bot.version-failed'

/** The ID these screens were first published under: a way back from a stopped version has one of its own. */
export function versionNow(): string {
  if (Updates.isEmbeddedLaunch || !Updates.updateId) return 'installed'
  const manifest = Updates.manifest as { extra?: { returnsTo?: { ids?: string[] } } } | undefined
  return manifest?.extra?.returnsTo?.ids?.[0] ?? Updates.updateId
}

/** A new version came and didn't start. The next check says so. */
export const noteDidNotStart = (version: string) => localStorage.setItem(failedKey, version)

/** Runs `check`, which asks our server for updates, saying with it what wasn't counted yet. */
export async function counting<Found>(check: () => Promise<Found>): Promise<Found> {
  const now: Counted = { day: new Date().toISOString().slice(0, 10), version: versionNow() }
  const before = lastCounted()
  // Counted today under the version it had then: it moves over.
  const was = before?.day === now.day ? before.version : null
  const failed = localStorage.getItem(failedKey)
  if (was === now.version && failed === null) return check()
  const said = { ...(was !== now.version && { count: now.version, ...(was !== null && { was }) }), ...(failed !== null && { failed }) }
  try {
    // Not being counted is no reason to go without updates.
    for (const [name, value] of Object.entries(said)) await Updates.setExtraParamAsync(name, value).catch(() => {})
    const found = await check()
    localStorage.setItem(countedKey, JSON.stringify(now))
    if (failed !== null) localStorage.removeItem(failedKey)
    return found
  } finally {
    // Expo keeps them for every check after.
    for (const name of Object.keys(said)) await Updates.setExtraParamAsync(name, null).catch(() => {})
  }
}

interface Counted {
  /** In UTC, as our server counts them. */
  day: string
  version: string
}

function lastCounted(): Counted | null {
  try {
    return JSON.parse(localStorage.getItem(countedKey) ?? 'null') as Counted | null
  } catch {
    return null
  }
}
