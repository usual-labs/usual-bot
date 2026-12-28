/**
 * Copies of what the gateway has: files you opened, and pictures in your chats. The rest of the
 * app's cache isn't here: a picture waiting in a message box is this phone's only one.
 */
import { Directory, Paths } from 'expo-file-system'
import { Image } from 'expo-image'
import { Observable } from '@/model/observable'
import { stopwatch, watch } from '@/model/watch/watch'

/** `files/source.ts` and `rooms/roomFile.ts`, `phone/api.ts`, and the picture view's own. */
const folders = ['opened', 'pictures', 'com.hackemist.SDImageCache']

class Copies extends Observable {
  /** Which file is where, for those who have asked. */
  private readonly known: Array<Map<string, unknown>> = []
  /** Moves on when they're cleared: what shows one asks for it again. */
  clearing = 0

  /** Forgets what's in `map` when the files go. */
  follow(map: Map<string, unknown>) {
    this.known.push(map)
  }

  bytes(): number {
    return folders.reduce((sum, name) => {
      const folder = new Directory(Paths.cache, name)
      return sum + (folder.exists ? (folder.size ?? 0) : 0)
    }, 0)
  }

  async clear() {
    const ms = stopwatch()
    const before = this.bytes()
    for (const map of this.known) map.clear()
    for (const name of folders.slice(0, 2)) {
      const folder = new Directory(Paths.cache, name)
      if (folder.exists) folder.delete()
    }
    await Image.clearDiskCache()
    this.clearing += 1
    this.changed()
    watch('copies.cleared', { kb: Math.round((before - this.bytes()) / 1024), ms: ms() })
  }
}

export const copies = new Copies()
