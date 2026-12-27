/**
 * The little of `idb` that Web/src/model/offline/OfflineCache.ts uses, over files: the offline copy
 * is one JSON file per gateway. In Caches, so it's never backed up, and iOS may clear it.
 */
import { Directory, File, Paths } from 'expo-file-system'

export async function openDB(name: string) {
  const folder = new Directory(Paths.cache, name)
  folder.create({ idempotent: true, intermediates: true })
  const file = (key: string) => new File(folder, `${encodeURIComponent(key)}.json`)
  return {
    async get(_store: string, key: string): Promise<unknown> {
      const kept = file(key)
      return kept.exists ? JSON.parse(await kept.text()) : undefined
    },
    async put(_store: string, value: unknown, key: string) {
      await file(key).write(JSON.stringify(value))
    },
    async delete(_store: string, key: string) {
      const kept = file(key)
      if (kept.exists) kept.delete()
    },
    async getAllKeys() {
      return folder.list().map((item) => decodeURIComponent(item.name.replace(/\.json$/, '')))
    }
  }
}
