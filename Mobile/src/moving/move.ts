/**
 * Brings today's iPhone app's sign-ins, drafts, unsent messages, pins, snoozes and settings over to
 * this one, for the version that takes its place. Only the rehearsal runs it here (`rehearse.ts`).
 *
 * What makes it safe to be stopped anywhere, by iOS or by a dead battery: nothing is written unless
 * everything could be read, what's already here is never written over, and the old things stay until
 * it's over, so the next start does the rest. The sign-in is the one thing that can't be kept twice for
 * long: a gateway gives a new refresh token at each renewal, so once this app has renewed, going back
 * to the old one means signing in again.
 */
import type { SavedState } from '@server/savedState'
import { type MacFiles, type Moved, moveOver } from '@/model/watch/moveOver'
import { stopwatch, watch } from '@/model/watch/watch'

export interface Places {
  signIns: SavedState
  text: { getItem(key: string): string | null; setItem(key: string, value: string): void; saved(): Promise<void> }
}

/** Set last: everything came over. */
const doneKey = 'usualbot.moved'
/** What `local` (Web/src/lib/storage.ts) puts before each name. */
const prefix = 'usualbot.'

export class Stopped extends Error {}

/** `null` when it was done before. `stopAfter` is the rehearsal's, for being stopped part way. */
export async function move(read: () => Promise<MacFiles>, to: Places, stopAfter?: 'signIns' | 'text'): Promise<Moved | null> {
  if (to.text.getItem(doneKey) !== null) return null
  const ms = stopwatch()
  const moved = await moveOver(await read())
  const readMs = ms()
  let added = 0
  await to.signIns.update((state) => {
    for (const gateway of moved.gateways) {
      // One you signed in to here since is newer than the old app's.
      if (state.gateways.some(({ id, address }) => id === gateway.id || address === gateway.address)) continue
      state.gateways.push(gateway)
      added++
    }
  })
  watch('move.sign_ins', { ms: ms(), added })
  if (stopAfter === 'signIns') throw new Stopped()
  let written = 0
  for (const [key, value] of Object.entries(moved.kept)) {
    if (to.text.getItem(prefix + key) !== null) continue
    to.text.setItem(prefix + key, value)
    written++
  }
  await to.text.saved()
  if (stopAfter === 'text') throw new Stopped()
  to.text.setItem(doneKey, String(Date.now()))
  await to.text.saved()
  watch('move.done', { ms: ms(), read_ms: readMs, written, left: moved.left.length, ...moved.counts })
  return moved
}
