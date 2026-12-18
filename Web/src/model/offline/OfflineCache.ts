/**
 * Port of HermesKit/Stores/OfflineCache.swift.
 *
 * The roster and recent messages from the last connection, so the page shows your chats straight
 * away and while offline. In IndexedDB, one record per gateway, kept across visits and deleted when
 * the gateway signs out or is removed (also when another browser signed it out: `keepOnly`). The
 * pictures in it are data URLs, and everything else is plain data, so it survives structured clone.
 * A browser that refuses storage (some private windows) just starts empty each time.
 */
import { type IDBPDatabase, openDB } from 'idb'
import type { CachedRoom, CachedThread } from '@/model/chat/cachedThread'
import type { Contact } from '@/model/contact'
import type { StoredPicture } from '@/model/roster/botPictures'

export interface OfflineSnapshot {
  version: 1
  contacts: Contact[]
  hiddenBots: Contact[]
  threads: Record<string, CachedThread>
  rooms: Record<string, CachedRoom>
  pictures: Record<string, StoredPicture>
}

const databaseName = 'usualbot'
const store = 'offline'

export class OfflineCache {
  private database: Promise<IDBPDatabase | null> | null = null
  /** One write at a time, in the order asked, so an older snapshot never lands last. */
  private writes: Promise<void> = Promise.resolve()

  constructor(private readonly name = databaseName) {}

  private open(): Promise<IDBPDatabase | null> {
    this.database ??= (async () => {
      if (typeof indexedDB === 'undefined') return null
      try {
        return await openDB(this.name, 1, {
          upgrade(database) {
            if (!database.objectStoreNames.contains(store)) database.createObjectStore(store)
          }
        })
      } catch {
        return null
      }
    })()
    return this.database
  }

  async load(gatewayId: string): Promise<OfflineSnapshot | null> {
    // A copy written just before, as you switched away and back, is read once it's in.
    await this.writes
    try {
      const snapshot = (await (await this.open())?.get(store, gatewayId)) as OfflineSnapshot | undefined
      return snapshot?.version === 1 && Array.isArray(snapshot.contacts) ? snapshot : null
    } catch {
      return null
    }
  }

  save(gatewayId: string, snapshot: OfflineSnapshot): Promise<void> {
    return this.queue(async (database) => {
      await database.put(store, snapshot, gatewayId)
    })
  }

  delete(gatewayId: string): Promise<void> {
    return this.queue(async (database) => {
      await database.delete(store, gatewayId)
    })
  }

  /** Deletes every gateway's copy but these: the rest were signed out or removed, maybe in another browser. */
  keepOnly(gatewayIds: string[]): Promise<void> {
    const kept = new Set(gatewayIds)
    return this.queue(async (database) => {
      for (const key of await database.getAllKeys(store)) if (!kept.has(String(key))) await database.delete(store, key)
    })
  }

  /** Waits for the writes so far, for tests and leaving. */
  settled(): Promise<void> {
    return this.writes
  }

  private queue(write: (database: IDBPDatabase) => Promise<void>): Promise<void> {
    const run = this.writes.then(async () => {
      const database = await this.open()
      if (!database) return
      try {
        await write(database)
      } catch (error) {
        // Full or refused: the next save tries again.
        console.warn('[usual-bot] Couldn’t save the offline copy:', error instanceof Error ? error.message : error)
      }
    })
    this.writes = run
    return run
  }
}

/** The page's one offline copy. */
export const offlineCache = new OfflineCache()
