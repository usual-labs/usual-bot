import { accessSync, constants } from 'node:fs'
import { dirname } from 'node:path'

/**
 * Whether the app at `bundle` can't be replaced where it is, so no update can go in: it was opened from
 * its disk image, or macOS runs a download nobody moved from a read-only place of its own.
 */
export function isStuck(bundle: string, isInApplications: boolean): boolean {
  // Not every account may write there, and an update asks for a password then.
  if (isInApplications) return false
  try {
    accessSync(dirname(bundle), constants.W_OK)
    return false
  } catch {
    return true
  }
}
