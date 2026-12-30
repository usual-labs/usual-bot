/**
 * Whether the Usual Bot plugin is in each Bot, from Hermes 1.0's `plugins.manage` `list`. A read only: it
 * never installs, toggles or links. Discovery follows links, so a dangling link gives no row. Nothing in
 * the answer says whether a plugin loaded.
 */
import type { RPC } from '@/gateway/rpc'
import { UsualPlugin } from '@/model/plugin'

export type PluginPresence =
  | 'enabled'
  /** The row is there, but it isn't on: counted and worded as missing. */
  | 'off'
  /** No row: not installed, a dangling link, or a slot holding something else. */
  | 'missing'

/** The plugin's row in a `list` answer. Throws when the answer has no `plugins`: a Hermes without `list` may answer something else. */
function pluginRow(result: unknown): Record<string, unknown> | null {
  const plugins = (result as { plugins?: unknown } | null)?.plugins
  if (!Array.isArray(plugins)) throw new Error('Not a list of plugins.')
  return plugins.find((plugin: Record<string, unknown> | null) => plugin?.name === UsualPlugin.name || plugin?.key === UsualPlugin.name) ?? null
}

export function pluginPresence(result: unknown): PluginPresence {
  const row = pluginRow(result)
  if (!row) return 'missing'
  return row.status === 'enabled' ? 'enabled' : 'off'
}

export interface PluginHealth {
  /** Profiles whose plugin is missing or off, the main Bot's first. */
  missing: string[]
  /** The main Bot's copy is on. A broken plugin is only read when it is. */
  mainEnabled: boolean
  /** The commit the main Bot's copy was installed at, when it was given one: an app that keeps the plugin up to date put it there (`keepPlugin.ts`). */
  pinned: string | null
}

/**
 * Asks every Bot, one at a time, whether it has the plugin on, the main Bot first. `null` when that
 * one can't say: an older Hermes, which isn't asked about the rest. A later Bot that fails is left out.
 * Stops once `isOn` says the link it asks on is gone.
 */
export async function readPluginHealth(rpc: RPC, profiles: string[], isOn: () => boolean = () => true): Promise<PluginHealth | null> {
  const health: PluginHealth = { missing: [], mainEnabled: false, pinned: null }
  for (const [index, profile] of profiles.entries()) {
    try {
      // Local disk plus a cached catalog: Hermes says the listing must stay fast.
      const list = await rpc.request('plugins.manage', { action: 'list', profile }, 15_000)
      const presence = pluginPresence(list)
      if (index === 0) {
        health.mainEnabled = presence === 'enabled'
        const pin = pluginRow(list)?.pinned_sha
        health.pinned = typeof pin === 'string' && pin ? pin : null
      }
      if (presence !== 'enabled') health.missing.push(profile)
    } catch {
      if (index === 0 || !isOn()) return null
    }
  }
  return health
}
