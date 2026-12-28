/** The files sent in a room: the gateway hands them over by themselves, not by path. Each is got once while the app runs. */
import { Directory, File, Paths } from 'expo-file-system'
import { extensionOf } from '@/features/files/fileKind'
import { keptRoomFile, readRoomFile } from '@/model/rooms/roomFiles'
import type { RoomFile } from '@/model/rooms/roomMessages'
import type { RoomThread } from '@/model/rooms/RoomThread'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { copies } from '../phone/copies'

const got = new Map<string, Promise<File>>()
copies.follow(got)

export function getRoomFile(room: RoomThread, file: RoomFile): Promise<File> {
  const known = got.get(file.attachmentId)
  if (known) return known
  const ms = stopwatch()
  const kind = extensionOf(file.name)
  const getting = load(room, file)
  got.set(file.attachmentId, getting)
  getting.then(
    () => watch('file.got', { kind, room: true, kb: Math.round(file.size / 1024), ms: ms() }),
    (error: unknown) => {
      got.delete(file.attachmentId)
      watch('problem.file', { kind, room: true, words: safeWords(error), ms: ms() })
    }
  )
  return getting
}

async function load(room: RoomThread, file: RoomFile): Promise<File> {
  // What's kept of yours is the file you picked.
  const kept = await keptRoomFile(room, file)
  if (kept instanceof File) return kept
  if (room.isSample) throw new Error('This file isn’t in the demo.')
  const folder = new Directory(Paths.cache, 'opened', encodeURIComponent(file.attachmentId))
  if (!folder.exists) folder.create({ intermediates: true })
  // Its name is the sender's: only the last part of it can name a file here.
  const place = new File(folder, file.name.split('/').at(-1) || 'File')
  place.write(await readRoomFile(room, file), { encoding: 'base64' })
  return place
}
