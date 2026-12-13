/**
 * Port of HermesKit/Roster/BotPauseCopy.swift.
 *
 * The gateway's copy of a Bot's pause, in the profile's `ui_meta['usual-bot']`: Hermes keeps it in
 * `profile.yaml` and sends it with every roster read, so your other devices show the Bot paused and
 * any of them can resume it. Hermes itself doesn't read it; the routines are what's held. The Mac
 * and iPhone write the same shape, so a pause made on one shows on the others.
 */
import type { RPC } from '@/gateway/rpc'
import type { BotPause } from '@/model/bots/pauses'

export interface PauseCopy {
  /** Seconds since 1970, as the Swift apps write it. */
  since: number
  routines: string[]
}

const namespace = 'usual-bot'
const attempts = 3

type JSONObject = Record<string, unknown>
const isObject = (value: unknown): value is JSONObject => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The copy in a `profiles.list` row's `ui_meta`, if any. */
export function parsePauseCopy(uiMeta: unknown): PauseCopy | undefined {
  const stored = isObject(uiMeta) ? uiMeta[namespace] : undefined
  const pause = isObject(stored) ? stored.pause : undefined
  if (!isObject(pause)) return undefined
  const since = typeof pause.since === 'number' && Number.isFinite(pause.since) ? pause.since : 0
  const routines = Array.isArray(pause.routines) ? pause.routines.filter((id): id is string => typeof id === 'string') : []
  return { since, routines }
}

/** The pause as this browser keeps it: settled, since another device made it. */
export function pauseFromCopy(copy: PauseCopy): BotPause {
  return { since: copy.since * 1000, heldRoutines: copy.routines, isSettled: true, isOnGateway: true }
}

/** `first`, then what `second` adds, without repeats. */
export function union(first: string[], second: string[]): string[] {
  const seen = new Set(first)
  return [...first, ...second.filter((id) => (seen.has(id) ? false : (seen.add(id), true)))]
}

interface Stored {
  copy?: PauseCopy
  /** `undefined` on an older gateway, which reports no revisions and takes writes unguarded. */
  revision?: number
}

async function read(rpc: RPC, profile: string): Promise<Stored> {
  const list = await rpc.request<unknown>('profiles.list', { include_sessions: false })
  const rows = isObject(list) && Array.isArray(list.profiles) ? list.profiles : null
  const row = rows?.find((item: unknown) => isObject(item) && item.name === profile)
  if (!isObject(row)) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
  const revisions = row.ui_meta_revisions
  let revision: number | undefined
  if (isObject(revisions)) {
    const value = revisions[namespace]
    revision = Math.max(typeof value === 'number' ? value : 0, 0)
  }
  return { copy: parsePauseCopy(row.ui_meta), revision }
}

/** `profiles.configure` merges `ui_meta` key by key and `null` deletes one. Answers `false` when another device wrote in between. */
async function write(rpc: RPC, profile: string, value: JSONObject | null, revision: number | undefined): Promise<boolean> {
  const params: JSONObject = { name: profile, ui_meta: { [namespace]: value } }
  if (revision !== undefined) params.ui_meta_expected_revisions = { [namespace]: revision }
  const result = await rpc.request<{ applied?: JSONObject }>('profiles.configure', params)
  if (result?.applied?.ui_meta_conflicts !== undefined && result.applied.ui_meta_conflicts !== null) return false
  if (result?.applied?.ui_meta !== true) throw new Error('The gateway didn’t keep it.')
  return true
}

const conflict = () => new Error('This Bot’s pause was changing on another device. Try again.')

export const PauseCopies = {
  /** The copy the gateway holds for `profile`, if any: another device's pause. */
  async current(rpc: RPC, profile: string): Promise<PauseCopy | undefined> {
    return (await read(rpc, profile)).copy
  },

  /**
   * Saves `pause` with whatever another device's copy already holds, so two devices pausing the
   * same Bot at once both keep the routines they turned off. Guarded by the namespace's revision,
   * read again on a conflict. Answers the pause as saved.
   */
  async merge(rpc: RPC, profile: string, pause: BotPause): Promise<BotPause> {
    for (let attempt = 0; attempt < attempts; attempt++) {
      const stored = await read(rpc, profile)
      const merged = { ...pause }
      if (stored.copy) {
        merged.heldRoutines = union(stored.copy.routines, pause.heldRoutines)
        merged.since = Math.min(pause.since, stored.copy.since * 1000)
      }
      if (await write(rpc, profile, { pause: { since: merged.since / 1000, routines: merged.heldRoutines } }, stored.revision)) return merged
    }
    throw conflict()
  },

  /** Takes the copy away for Resume, guarded as `merge` is. Answers the routines it held, which may be more than this browser knew of. */
  async take(rpc: RPC, profile: string): Promise<string[]> {
    for (let attempt = 0; attempt < attempts; attempt++) {
      const stored = await read(rpc, profile)
      if (!stored.copy) return []
      if (await write(rpc, profile, null, stored.revision)) return stored.copy.routines
    }
    throw conflict()
  }
}
