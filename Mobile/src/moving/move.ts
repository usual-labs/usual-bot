/**
 * Brings what the SwiftUI app kept, whose place this one takes on the phone, over to where this one keeps
 * it: sign-ins, drafts, unsent messages, pins, snoozes and settings.
 *
 * What makes it safe to be stopped anywhere, by iOS or by a dead battery: nothing is written unless
 * everything could be read, what's already here is never written over, and the old things stay until
 * a later start has read what came from the phone, so the next start does the rest. The sign-in is the one
 * thing that can't be kept twice for long: a gateway gives a new refresh token at each renewal, so once
 * this app has renewed, going back to the old one means signing in again.
 */
import * as SecureStore from 'expo-secure-store'
import type { SavedState } from '@server/savedState'
import { type Moved, moveOver, type OldFiles } from '@/model/moveOver'
import { stopwatch, watch } from '@/model/watch/watch'
import { phoneKey, secureOptions } from '../phone/phoneKey'

export interface Places {
  signIns: SavedState
  text: { getItem(key: string): string | null; setItem(key: string, value: string): void; saved(): Promise<void> }
}

/** Set last: everything came over. */
export const doneKey = 'usualbot.moved'
/** What `local` (Web/src/lib/storage.ts) puts before each name. */
const prefix = 'usualbot.'

export async function move(old: OldFiles, to: Places): Promise<Moved> {
  const ms = stopwatch()
  const moved = await moveOver(old)
  let added = 0
  await to.signIns.update((state) => {
    for (const gateway of moved.gateways) {
      // One you signed in to here since is newer than the old app's.
      if (state.gateways.some(({ id, address }) => id === gateway.id || address === gateway.address)) continue
      state.gateways.push(gateway)
      added++
    }
  })
  for (const [gateway, phone] of Object.entries(moved.phones)) if (!(await SecureStore.getItemAsync(phoneKey(gateway), secureOptions))) await SecureStore.setItemAsync(phoneKey(gateway), JSON.stringify(phone), secureOptions)
  let written = 0
  for (const [key, value] of Object.entries(moved.kept)) {
    if (to.text.getItem(prefix + key) !== null) continue
    to.text.setItem(prefix + key, value)
    written++
  }
  await to.text.saved()
  to.text.setItem(doneKey, String(Date.now()))
  await to.text.saved()
  watch('move.done', { ms: ms(), added, written, left: moved.left.length, ...moved.counts })
  return moved
}
