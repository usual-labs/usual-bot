/**
 * The roster and recent messages from the last connection, so the page shows your chats straight
 * away and while offline. One record per gateway, deleted when the gateway signs out or is
 * removed (also when another window signed it out: `keepOnly`). The pictures in it are data URLs.
 */
import type { CachedRoom, CachedThread } from '@/model/chat/cachedThread'
import type { Contact } from '@/model/contact'
import { KeptCopies } from '@/model/offline/KeptCopies'
import type { StoredPicture } from '@/model/roster/botPictures'

export interface OfflineSnapshot {
  version: 1
  contacts: Contact[]
  hiddenBots: Contact[]
  threads: Record<string, CachedThread>
  rooms: Record<string, CachedRoom>
  pictures: Record<string, StoredPicture>
  /** What each Bot's artifacts were (`Artifacts.kept`), so their cards have their names from the start. */
  artifacts?: unknown
}

export class OfflineCache extends KeptCopies<OfflineSnapshot> {
  constructor(name = 'usualbot') {
    super(name)
  }

  protected isWhole(value: unknown): value is OfflineSnapshot {
    const snapshot = value as OfflineSnapshot | undefined
    return snapshot?.version === 1 && Array.isArray(snapshot.contacts)
  }
}

/** The page's one offline copy. */
export const offlineCache = new OfflineCache()
