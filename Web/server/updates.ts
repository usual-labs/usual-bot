import type { UpdateInfo } from '../shared/api.js'
import { config } from './config.js'

/**
 * Asks Usual's update service (the one the Apple apps' TestFlight builds ask) whether a newer web
 * image exists, every 6 hours. Only images our workflow builds ask (`USUALBOT_UPDATES=1`), so forks
 * and self-built images never call out, and a deployer can turn it off.
 */
const INTERVAL_MS = 6 * 60 * 60 * 1000
let latest: UpdateInfo | undefined
let checkedAt = 0

export function update(): UpdateInfo | undefined {
  if (config.updates && Date.now() - checkedAt > INTERVAL_MS) void check()
  return latest && latest.build > config.build.build ? latest : undefined
}

async function check() {
  checkedAt = Date.now()
  try {
    const response = await fetch(config.updatesURL, { signal: AbortSignal.timeout(10_000) })
    if (!response.ok) return
    // The service sends build numbers as strings, as App Store Connect does.
    const body = (await response.json()) as { web?: { version?: unknown; build?: unknown } | null }
    const build = Number(body.web?.build)
    if (Number.isSafeInteger(build) && build > 0) {
      latest = { version: typeof body.web?.version === 'string' ? body.web.version : '', build }
    }
  } catch {
    // Offline or the service is down: try again at the next interval.
  }
}
