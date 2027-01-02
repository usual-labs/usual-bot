/** Made-up syncing: the theme and the bubbles are the same on your other devices, and choosing more works until the page closes. */
import { registerDemo } from '@/demo/registry'
import { madeUpSynced, Synced, type SyncedAnswer, type SyncedEntry, type SyncedMemory, type SyncedPlace } from '@/model/settings/Synced'

/** A gateway's plugin, as long as the page is open. */
export function madeUpPlace(): SyncedPlace {
  const settings = new Map<string, SyncedEntry>()
  let rev = 1
  const answer = (): SyncedAnswer => ({ rev, settings: [...settings.values()] })
  return {
    read: async () => answer(),
    change: async (_device, follow, leave) => {
      rev++
      for (const [id, { value, at }] of Object.entries(follow)) settings.set(id, { id, value, at, since: settings.get(id)?.since ?? rev })
      for (const id of leave) settings.delete(id)
      return answer()
    },
    keys: async () => null
  }
}

/** What a device remembers, kept nowhere. */
export function madeUpMemory(): SyncedMemory {
  const values = new Map<string, unknown>()
  return { getJSON: <T>(key: string, fallback: T) => (values.get(key) as T | undefined) ?? fallback, setJSON: (key, value) => void values.set(key, value) }
}

registerDemo((model, { flags }) => {
  const place = madeUpPlace()
  const synced = new Synced(model.id, () => place, madeUpMemory())
  if (!flags.has('demo-plugin-update')) synced.heard(1)
  synced.choose(['theme', 'replyBubbles'], true)
  madeUpSynced.set(model, synced)
})
