/**
 * Records kept in IndexedDB (files on the iPhone), one database for each kind: a gateway's chats, an
 * artifact's page. Everything in them is plain data, so it survives structured clone. Where storage fails,
 * the app just starts empty.
 */
import { type IDBPDatabase, openDB } from 'idb'

const store = 'offline'

export abstract class KeptCopies<Copy> {
  private database: Promise<IDBPDatabase | null> | null = null
  /** One write at a time, in the order asked, so an older copy never lands last. */
  private writes: Promise<void> = Promise.resolve()

  constructor(private readonly name: string) {}

  /** Whether what's there is a copy this version can read. */
  protected abstract isWhole(value: unknown): value is Copy

  /** Which gateway's a record is, from its key. */
  protected gatewayOf(key: string): string {
    return key
  }

  private open(): Promise<IDBPDatabase | null> {
    this.database ??= (async () => {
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

  async load(key: string): Promise<Copy | null> {
    // A copy written just before, as you switched away and back, is read once it's in.
    await this.writes
    try {
      const copy: unknown = await (await this.open())?.get(store, key)
      return this.isWhole(copy) ? copy : null
    } catch {
      return null
    }
  }

  save(key: string, copy: Copy): Promise<void> {
    return this.queue(async (database) => {
      await database.put(store, copy, key)
    })
  }

  delete(key: string): Promise<void> {
    return this.queue(async (database) => {
      await database.delete(store, key)
    })
  }

  /** Deletes what's kept for every gateway but these: the rest were signed out or removed, maybe in another window. */
  keepOnly(gatewayIds: string[]): Promise<void> {
    const kept = new Set(gatewayIds)
    return this.deleteWhere((gateway) => !kept.has(gateway))
  }

  /** Deletes everything kept for a gateway. */
  forgetGateway(gatewayId: string): Promise<void> {
    return this.deleteWhere((gateway) => gateway === gatewayId)
  }

  /** Waits for the writes so far, for tests and leaving. */
  settled(): Promise<void> {
    return this.writes
  }

  private deleteWhere(goes: (gatewayId: string) => boolean): Promise<void> {
    return this.queue(async (database) => {
      for (const key of await database.getAllKeys(store)) if (goes(this.gatewayOf(String(key)))) await database.delete(store, key)
    })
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
