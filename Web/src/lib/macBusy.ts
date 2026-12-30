/**
 * Tells the Mac app while this window has a call or a dictation on, so an update that goes in by itself
 * waits for them to end (Desktop/src/updates.ts). Each holder says when it starts and stops.
 */
import { desktopMac } from '@/lib/desktop'

const holders = new Set<object>()

export const isMacBusy = () => holders.size > 0

export function setMacBusy(holder: object, busy: boolean) {
  const was = isMacBusy()
  if (busy) holders.add(holder)
  else holders.delete(holder)
  if (was !== isMacBusy()) desktopMac?.setBusy?.(isMacBusy())
}
