import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** What `pnpm package` wrote into the app it made (scripts/package.mjs); a checkout has none of it. */
export interface Bundled {
  /** The app group shared with the extensions, named after the certificate's team. */
  group: string | null
  /** Where updates are looked for. */
  feed: string | null
  /** The update rehearsal's builds open the demo: they must never meet real sign-ins. */
  demo: boolean
}

export function bundledFrom(text: string | null): Bundled {
  let value: Partial<Record<keyof Bundled, unknown>> = {}
  try {
    value = (JSON.parse(text ?? '{}') as typeof value | null) ?? {}
  } catch {
    // An app without it works as before.
  }
  const { group, feed, demo } = value
  return {
    group: typeof group === 'string' && /^[A-Z0-9]{10}\.[\w.-]+$/.test(group) ? group : null,
    feed: typeof feed === 'string' && isFeed(feed) ? feed : null,
    demo: demo === true
  }
}

/** Updates come over https, or from this Mac in the rehearsal: Squirrel checks the signature, not the way there. */
function isFeed(address: string): boolean {
  try {
    const url = new URL(address)
    return url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1')
  } catch {
    return false
  }
}

export function readBundled(appPath: string): Bundled {
  try {
    return bundledFrom(readFileSync(join(appPath, 'web', 'bundled.json'), 'utf8'))
  } catch {
    return bundledFrom(null)
  }
}
