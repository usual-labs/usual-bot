import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** What `pnpm package` wrote into the app it made (scripts/package.mjs); a checkout has none of it. */
export interface Bundled {
  /** The app group shared with the extensions, named after the certificate's team. */
  group: string | null
  /** Our service's address for updates. */
  feed: string | null
}

export function bundledFrom(text: string | null): Bundled {
  let value: Partial<Record<keyof Bundled, unknown>> = {}
  try {
    value = (JSON.parse(text ?? '{}') as typeof value | null) ?? {}
  } catch {
    // An app without it works as before.
  }
  const { group, feed } = value
  return {
    group: typeof group === 'string' && /^[A-Z0-9]{10}\.[\w.-]+$/.test(group) ? group : null,
    feed: typeof feed === 'string' && isFeed(feed) ? feed : null
  }
}

const isFeed = (address: string) => URL.parse(address)?.protocol === 'https:'

export function readBundled(appPath: string): Bundled {
  try {
    return bundledFrom(readFileSync(join(appPath, 'web', 'bundled.json'), 'utf8'))
  } catch {
    return bundledFrom(null)
  }
}
