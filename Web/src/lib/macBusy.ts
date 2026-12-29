/**
 * Tells the Mac app while this window has a call or a dictation on, so an update that goes in by itself
 * waits for them to end (Desktop/src/updates.ts). Each holder says when it starts and stops.
 */
import { desktopMac } from '@/lib/desktop'

const holders = new Set<object>()

export function setMacBusy(holder: object, busy: boolean) {
  const was = holders.size > 0
  if (busy) holders.add(holder)
  else holders.delete(holder)
  if (was !== holders.size > 0) desktopMac?.setBusy?.(holders.size > 0)
}
