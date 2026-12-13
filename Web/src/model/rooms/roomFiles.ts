/**
 * Port of HermesKit/Rooms/RoomThread+Files.swift: files in rooms (Hermes 0.22.7 and later). Each
 * goes up on its own (`groups.attachment.upload`), then the message names them (`groups.send`'s
 * `attachments`). They come back from the gateway, not from a path: a room's members are other
 * profiles, perhaps on other machines.
 */
import { describeError } from '@/gateway/errors'
import { InvalidResponse } from '@/gateway/channel'
import { field, int, str, uuid } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import type { Attachment } from '@/model/chat/attachment'
import { blobBase64 } from '@/model/chat/threadSending'
import { Disconnected } from '@/model/profile/http'
import { parseRoomEvent } from '@/model/rooms/room'
import { userEventId } from '@/model/rooms/roomContext'
import { fileManifest, type RoomFile, type RoomFileKind, roomUpload } from '@/model/rooms/roomMessages'
import type { RoomThread } from '@/model/rooms/RoomThread'

/** The gateway's limits (`session_rules/hosted_attachments.py`). */
export const maxRoomFiles = 8
export const maxRoomFileBytes = 15_000_000
export const maxRoomMessageBytes = 25_000_000

interface FileCache {
  /** Files' bytes by attachment ID: what you sent, small ones read back, and the demo's, which may still be being made. */
  downloaded: Map<string, Blob | Promise<Blob>>
  /** The upload ID each file went up under, by attachment: sending again reuses it, so the gateway files it once. */
  uploadIds: Map<string, string>
}

const caches = new WeakMap<RoomThread, FileCache>()

function cacheOf(room: RoomThread): FileCache {
  let cache = caches.get(room)
  if (!cache) {
    cache = { downloaded: new Map(), uploadIds: new Map() }
    caches.set(room, cache)
  }
  return cache
}

/** Whether files can go with a message here: the gateway lists both calls. */
export function takesFiles(room: RoomThread): boolean {
  return room.methods.has('groups.attachment.upload') && room.methods.has('groups.attachment.download')
}

/** Whether files sent here can be opened. */
export function opensFiles(room: RoomThread): boolean {
  return room.methods.has('groups.attachment.download')
}

/** Why `files` can't go with a message, in the room's words; `null` when they can. */
export function filesProblem(files: Attachment[]): string | null {
  if (files.length > maxRoomFiles) return `A room message takes up to ${maxRoomFiles} files. Remove some and send again.`
  const large = files.find((file) => file.data.size > maxRoomFileBytes)
  if (large) return `“${large.name}” is over the room’s 15 MB limit for a file.`
  if (files.reduce((total, file) => total + file.data.size, 0) > maxRoomMessageBytes) {
    return 'These files come to more than the room’s 25 MB for one message. Send them in parts.'
  }
  return null
}

/**
 * Sends `text` with `files`. Every file goes up first; if one doesn't, nothing is sent and both
 * stay in the message box, which is why this answers whether it sent.
 */
export async function sendWithFiles(room: RoomThread, text: string, files: Attachment[]): Promise<boolean> {
  const words = text.trim()
  if (files.length === 0) {
    room.send(words)
    return true
  }
  const problem = filesProblem(files)
  if (problem !== null) {
    room.addNotice(problem)
    return false
  }
  if (room.isSample) {
    await postSample(room, words, files)
    return true
  }
  const link = room.context.link()
  if (!room.canSend || !takesFiles(room) || !link) return false
  const cache = cacheOf(room)
  const clientId = uuid().toLowerCase()
  room.pending = [...room.pending, { id: clientId, text: words, eventId: userEventId(clientId), files: files.map((file) => file.name) }]
  room.update()
  try {
    const sent: RoomFile[] = []
    for (const file of files) sent.push(await upload(room, file, link, cache))
    await link.request('groups.send', {
      room_id: room.roomId,
      event_id: clientId,
      payload: { text: words, thread_id: clientId, attachments: sent.map(fileManifest) }
    })
    // What you sent is in this browser already: it shows without being read back.
    files.forEach((file, index) => {
      cache.downloaded.set(sent[index].attachmentId, file.data)
      cache.uploadIds.delete(file.id)
    })
    void room.sync()
    return true
  } catch (error) {
    room.pending = room.pending.filter((message) => message.id !== clientId)
    room.addNotice(`Your message and its files didn’t send, so they’re still in the message box: ${describeError(error)}`)
    return false
  }
}

/** Time for a file to go up or come down: a chat's upload allowance, roughly 100 KB/s at worst. */
const transferTimeout = (bytes: number) => (30 + Math.floor(bytes / 100_000)) * 1000

const kinds: RoomFileKind[] = ['image', 'pdf', 'file']

async function upload(room: RoomThread, file: Attachment, link: Link, cache: FileCache): Promise<RoomFile> {
  const bytes = new Uint8Array(await file.data.arrayBuffer())
  const shape = roomUpload(file.name, bytes)
  const uploadId = cache.uploadIds.get(file.id) ?? `up-${uuid().toLowerCase()}`
  cache.uploadIds.set(file.id, uploadId)
  const result = await link.request(
    'groups.attachment.upload',
    { room_id: room.roomId, upload_id: uploadId, kind: shape.kind, name: shape.name, mime: shape.mime, data_base64: await blobBase64(file.data) },
    transferTimeout(bytes.length)
  )
  const id = str(field(result, 'attachment_id'))
  if (id === undefined) throw new InvalidResponse()
  // As the gateway filed it, which the message must name exactly.
  const kind = str(field(result, 'kind')) as RoomFileKind | undefined
  return {
    attachmentId: id,
    eventId: '',
    kind: kind !== undefined && kinds.includes(kind) ? kind : shape.kind,
    name: str(field(result, 'name')) ?? shape.name,
    size: int(field(result, 'size')) ?? bytes.length,
    mime: str(field(result, 'mime')) ?? shape.mime
  }
}

/** A file's bytes: from this browser when it has them, else from the gateway. Files of 4 MB or less are kept while the page is open. */
export async function roomFileData(room: RoomThread, file: RoomFile): Promise<Blob> {
  const cache = cacheOf(room)
  const known = cache.downloaded.get(file.attachmentId)
  if (known) return await known
  const link = room.context.link()
  if (!link) throw new Disconnected()
  const result = await link.request(
    'groups.attachment.download',
    { room_id: room.roomId, event_id: file.eventId, attachment_id: file.attachmentId },
    transferTimeout(file.size)
  )
  const encoded = str(field(result, 'data_base64'))
  if (encoded === undefined) throw new InvalidResponse()
  let binary: string
  try {
    binary = atob(encoded)
  } catch {
    throw new InvalidResponse()
  }
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  const data = new Blob([bytes], { type: file.mime })
  // Images are what's shown again; the cache holds the small ones a scroll comes back to.
  if (bytes.length <= 4_000_000) cache.downloaded.set(file.attachmentId, data)
  return data
}

/** The demo: a file the room already has, by attachment ID. */
export function keepRoomFile(room: RoomThread, attachmentId: string, data: Blob | Promise<Blob>) {
  cacheOf(room).downloaded.set(attachmentId, data)
}

/** The demo has no gateway: your message shows at once, files and all, and nobody answers. */
export async function postSample(room: RoomThread, text: string, files: Attachment[]) {
  const eventId = `demo-${uuid().toLowerCase()}`
  const cache = cacheOf(room)
  const manifest = await Promise.all(
    files.map(async (file) => {
      const shape = roomUpload(file.name, new Uint8Array(await file.data.arrayBuffer()))
      const id = 'att_' + uuid().replace(/-/g, '').toLowerCase()
      cache.downloaded.set(id, file.data)
      return { attachment_id: id, kind: shape.kind, name: shape.name, size: file.data.size, mime: shape.mime }
    })
  )
  const event = parseRoomEvent({
    seq: room.cursor + 1,
    event_id: eventId,
    kind: 'message.user',
    actor: { kind: 'user', id: 'you' },
    payload: { text, thread_id: eventId, ...(manifest.length > 0 ? { attachments: manifest } : {}) },
    created_at: Date.now() / 1000
  })
  if (event) room.state.apply([event])
  room.update()
}

const pathPrefix = 'room-file:'

/**
 * How the picture viewer names a room's file: it steps through paths, and a room's files have
 * none, only their attachment ID.
 */
export function roomFilePath(attachmentId: string): string {
  return pathPrefix + attachmentId
}

/** The room's file `path` names (`roomFilePath`); `null` for any other path. */
export function roomFileAt(room: RoomThread, path: string): RoomFile | null {
  if (!path.startsWith(pathPrefix)) return null
  const id = path.slice(pathPrefix.length)
  for (const files of room.state.files.values()) {
    const file = files.find((item) => item.attachmentId === id)
    if (file) return file
  }
  return null
}

/** The pictures that came with message `itemId`, for the picture viewer. */
export function roomPictures(room: RoomThread, itemId: number): Array<{ path: string; name: string }> {
  return (room.state.files.get(itemId) ?? []).filter((file) => file.kind === 'image').map((file) => ({ path: roomFilePath(file.attachmentId), name: file.name }))
}
