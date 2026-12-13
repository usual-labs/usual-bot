/**
 * Port of HermesKit/Push/UsualPlugin.swift's `install(profiles:on:link:)` and `linkProfiles(on:)`,
 * and AppModel+Plugin.swift's `installPlugin()`: one copy of the plugin, in the main Bot, and every
 * other Bot linked to it (decisions.md › The gateway plugin).
 *
 * Install and Update run `plugins.manage install` (force, enable) into `default` only, then
 * `POST /api/plugins/usual-bot/links` (plugin 0.19.0 and later), then turn the plugin on in every
 * linked Bot. Hermes refuses to install over a slot that's a link, so a linked Bot is only ever
 * turned on. Where the route doesn't answer (an older plugin, or a Webapp serving another profile)
 * each Bot gets its own copy, as before, and a later Install or Update turns copies into links.
 */
import { describeError, errorWords } from '@/gateway/errors'
import type { GatewayHTTP } from '@/gateway/http'
import type { RPC } from '@/gateway/rpc'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type ProfileInstall, UsualPlugin } from '@/model/plugin'

/** What a profile's slot holds after linking: a link to the main Bot's copy. */
const linkedResults = new Set(['linked', 'kept', 'relinked', 'replaced'])
/** Something else by that name, which the route leaves alone and so does the app. */
const foreignResult = 'foreign'

/** What the link route did with each profile's `plugins/usual-bot`, by profile; `null` when it didn't answer. */
export type Linker = () => Promise<Record<string, string> | null>

/** Asks the main Bot's plugin to link every other Bot to its copy. `null` when it can't: an older plugin (404), another profile's Webapp (403), or no copy there (409). */
export async function linkProfiles(http: GatewayHTTP): Promise<Record<string, string> | null> {
  try {
    const answer = await http<{ profiles?: Array<{ name?: unknown; result?: unknown }> }>(`${UsualPlugin.path}/links`, { method: 'POST' })
    if (!Array.isArray(answer?.profiles)) return null
    return Object.fromEntries(answer.profiles.flatMap((row) => (typeof row.name === 'string' && typeof row.result === 'string' ? [[row.name, row.result]] : [])))
  } catch {
    return null
  }
}

async function copy(rpc: RPC, profile: string): Promise<boolean> {
  const result = await rpc.request<{ restart_required?: boolean }>(
    'plugins.manage',
    { action: 'install', identifier: UsualPlugin.source, force: true, enable: true, profile },
    180_000
  )
  return result?.restart_required === true
}

async function turnOn(rpc: RPC, profile: string): Promise<boolean> {
  const result = await rpc.request<{ restart_required?: boolean }>('plugins.manage', { action: 'toggle', name: UsualPlugin.name, enable: true, profile })
  return result?.restart_required === true
}

async function removeReplaced(rpc: RPC, profile: string) {
  for (const old of UsualPlugin.replaced) {
    // Most profiles never had one or the other: "not found" is fine.
    await rpc.request('plugins.manage', { action: 'remove', name: old, profile }).catch(() => undefined)
  }
}

/** Turns the plugin on in a Bot the route linked, leaves a Bot with a foreign plugin by this name alone, and copies it into any other. */
async function give(rpc: RPC, profile: string, linked: string | undefined): Promise<boolean> {
  if (linked === foreignResult) return false
  if (linked && linkedResults.has(linked)) return turnOn(rpc, profile)
  try {
    return await copy(rpc, profile)
  } catch (error) {
    // Linked by the script, or by the route on an earlier Update; the main Bot's copy is it.
    if (describeError(error).includes('is a link to')) return turnOn(rpc, profile)
    throw error
  }
}

/**
 * Installs the plugin into the main Bot, or replaces its copy there, links every other Bot to it,
 * and turns it on in each. Stops at the first Bot that fails; the ones before it keep theirs.
 * `force` is the user's yes to Hermes's install scan ("caution"). True when the gateway has to
 * restart before the plugin runs.
 */
export async function installLinked(rpc: RPC, profiles: string[], link: Linker, onProfile?: (result: ProfileInstall) => void): Promise<boolean> {
  const step = async (profile: string, work: () => Promise<boolean>) => {
    try {
      const restart = await work()
      onProfile?.({ profile, ok: true, restart })
      return restart
    } catch (error) {
      onProfile?.({ profile, ok: false, problem: describeError(error) })
      throw error
    }
  }
  let restart = await step('default', () => copy(rpc, 'default'))
  await removeReplaced(rpc, 'default')
  const others = profiles.filter((profile) => profile !== 'default')
  if (!others.length) return restart
  const linked = (await link()) ?? {}
  for (const profile of others) {
    restart = (await step(profile, () => give(rpc, profile, linked[profile]))) || restart
    await removeReplaced(rpc, profile)
  }
  return restart
}

/** Every Bot's profile, hidden ones too, from Hermes's own list. */
export async function allProfiles(rpc: RPC): Promise<string[]> {
  const list = await rpc.request<{ profiles?: Array<{ name?: unknown }> }>('profiles.list', { include_sessions: false })
  if (!Array.isArray(list?.profiles)) throw new Error(errorWords.invalidResponse)
  return list.profiles.flatMap((row) => (typeof row.name === 'string' ? [row.name] : []))
}

/** Installs or updates the plugin on the gateway in use, then asks again what it has. True when the gateway has to restart first. */
export async function installUsualPlugin(model: GatewayModel, onProfile?: (result: ProfileInstall) => void): Promise<boolean> {
  const rpc = model.onlineLink
  const http = model.http
  if (!rpc || !http) throw new Error(errorWords.notConnected)
  const restart = await installLinked(rpc, await allProfiles(rpc), () => linkProfiles(http), onProfile)
  await model.plugin.refresh(http)
  return restart
}
