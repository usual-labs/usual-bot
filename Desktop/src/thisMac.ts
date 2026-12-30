import { execFile } from 'node:child_process'
import type { HermesHere } from '../../Web/shared/desktop.js'

/** The Webapp's default port, then the older dashboard's. */
export const hermesPorts: readonly number[] = [9120, 9119]
/** Short: a closed port refuses at once, and nothing else on this Mac should take long. */
const answerMs = 2_000

/**
 * The Hermes on this Mac, asked at 127.0.0.1 for its public `GET /api/status`, which needs no
 * sign-in: the one that offers a sign-in first, else whichever answered. Reads only.
 */
export async function hermesHere(ports: readonly number[] = hermesPorts, within = answerMs): Promise<HermesHere | null> {
  let answered: HermesHere | null = null
  for (const port of ports) {
    const here = await ask(`http://127.0.0.1:${port}`, within)
    if (here?.canSignIn) return here
    answered ??= here
  }
  return answered
}

/** This Mac's name in System Settings › General › About; `null` when it can't be read. `os.hostname()` is another one. */
export function macName(): Promise<string | null> {
  return new Promise((resolve) => execFile('/usr/sbin/scutil', ['--get', 'ComputerName'], { timeout: answerMs }, (error, out) => resolve(error ? null : out.trim() || null)))
}

async function ask(address: string, within: number): Promise<HermesHere | null> {
  try {
    // Another program's port could send this anywhere, so only its own answer counts.
    const response = await fetch(`${address}/api/status`, { redirect: 'error', signal: AbortSignal.timeout(within), headers: { accept: 'application/json' } })
    if (!response.ok) return null
    const status = (await response.json()) as { version?: unknown; auth_required?: unknown; auth_flows?: unknown } | null
    // Every Hermes names its version here; another server's JSON doesn't.
    if (typeof status?.version !== 'string') return null
    return {
      address,
      version: status.version,
      signInRequired: status.auth_required === true,
      canSignIn: Array.isArray(status.auth_flows) && status.auth_flows.includes('native_pkce')
    }
  } catch {
    return null
  }
}
