/**
 * Port of UsualUI/Pictures/ChatPicture.swift and PictureZoom.swift: the pictures of a chat or room
 * the picture viewer steps through, and how far it's zoomed into one.
 *
 * They're the ones in the messages loaded here: pictures you sent, a reply's files, the paths its
 * words name, and those sent with a room's message.
 */
import { fileKind } from '@/features/files/fileKind'
import { stamp } from '@/features/sidebar/speech'
import { messageBlocks, namedFiles } from '@/features/thread/markdownBlocks'
import { fileName } from '@/features/thread/mediaSource'
import { refName, splitAttachments } from '@/model/chat/attachment'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { roomFileAddress } from '@/model/rooms/roomFiles'
import type { RoomFile } from '@/model/rooms/roomMessages'

export type PictureAuthor = { kind: 'you' } | { kind: 'agent' } | { kind: 'member'; name: string }

export interface ChatPicture {
  id: string
  path: string
  name: string
  /** Whose files the path names: a room member's, or `null` for the chat's own. */
  profile: string | null
  author: PictureAuthor | null
  /** When it was sent, in ms. */
  date: number | null
  /** The message that holds it, for Show in Chat. */
  itemId: number | null
  /** All there is of a picture waiting in the message box, not sent yet. */
  blob?: Blob
}

/** A room member's name and the profile its files live in. */
export type MemberOf = (id: string) => { name: string; profile: string | null }

const isPicture = (path: string) => fileKind(path) === 'image'

/** Pictures a reply holds, in order: its files, the ones its Markdown shows, and the paths its words name. */
function replyPictures(text: string): string[] {
  const paths: string[] = []
  for (const block of messageBlocks(text)) {
    if (block.kind === 'media') paths.push(block.path)
    else if (block.kind === 'markdown') {
      for (const match of block.text.matchAll(/!\[[^\]]*\]\((\/[^)\s]+)\)/g)) paths.push(decodeURIComponentSafely(match[1]))
      paths.push(...namedFiles(block.text))
    }
  }
  return [...new Set(paths)].filter(isPicture)
}

function decodeURIComponentSafely(path: string): string {
  try {
    return decodeURI(path)
  } catch {
    return path
  }
}

/** The chat's pictures, oldest first, each where its message is. `sent`: the files sent with a room's messages, by message, where they can be read back. */
export function picturesIn(items: readonly TranscriptItem[], memberOf?: MemberOf, sent?: ReadonlyMap<number, readonly RoomFile[]>): ChatPicture[] {
  const pictures: ChatPicture[] = []
  const add = (item: TranscriptItem, path: string, name: string, author: PictureAuthor, profile: string | null) =>
    pictures.push({ id: `${item.id}:${pictures.length}`, path, name, profile, author, date: item.date, itemId: item.id })
  for (const item of items) {
    const content = item.content
    if (content.kind === 'user') {
      for (const ref of splitAttachments(content.text).attachments) {
        if (ref.kind === 'image' || isPicture(ref.path)) add(item, ref.path, refName(ref) || fileName(ref.path), { kind: 'you' }, null)
      }
    } else if (content.kind === 'assistant') {
      for (const path of replyPictures(content.text)) add(item, path, fileName(path), { kind: 'agent' }, null)
    } else if (content.kind === 'member') {
      const member = memberOf?.(content.id) ?? { name: content.id, profile: null }
      for (const path of replyPictures(content.text)) add(item, path, fileName(path), { kind: 'member', name: member.name }, member.profile)
    }
    for (const file of sent?.get(item.id) ?? []) {
      if (file.kind === 'image') add(item, roomFileAddress(file), file.name, content.kind === 'member' ? { kind: 'member', name: memberOf?.(content.id).name ?? content.id } : { kind: 'you' }, null)
    }
  }
  return pictures
}

/** Where the picture opened sits among `pictures`: the newest that's the same file. A picture sent twice is one file, and the newest is the likelier one. */
export function pictureIndex(pictures: readonly ChatPicture[], path: string, profile: string | null): number | null {
  for (let index = pictures.length - 1; index >= 0; index--) {
    const picture = pictures[index]
    if (picture.path === path && (picture.profile === null || profile === null || picture.profile === profile)) return index
  }
  return null
}

/** A pile's pictures, each the chat's own when it holds it, so its caption and Show in Chat stay right. */
export function pilePictures(pictures: readonly ChatPicture[], paths: readonly string[], profile: string | null): ChatPicture[] {
  return paths.map((path, index) => {
    const at = pictureIndex(pictures, path, profile)
    return at === null ? { id: `opened-${index}`, path, name: fileName(path), profile, author: null, date: null, itemId: null } : pictures[at]
  })
}

/** Further than this between press and release, it was a drag. */
const clickSlop = 4

/**
 * Whether a click closes the viewer: one beside the picture, at full size, that stayed put, and that
 * was meant for the viewer rather than bringing the window forward or closing a menu.
 */
export function clickCloses(click: { beside: boolean; zoomed: boolean; moved: { x: number; y: number }; pressedAt: number; quietSince: number }): boolean {
  return click.beside && !click.zoomed && Math.abs(click.moved.x) <= clickSlop && Math.abs(click.moved.y) <= clickSlop && click.pressedAt > click.quietSince
}

/** "from you", or from the chat's Bot or a room's member. */
export function pictureFrom(picture: ChatPicture, chatName: string): string | null {
  if (!picture.author) return null
  if (picture.author.kind === 'you') return 'from you'
  return `from ${picture.author.kind === 'agent' ? chatName : picture.author.name}`
}

/** "Picture 3 of 12, from Forge, Yesterday": what a screen reader says. */
export function spokenPicture(picture: ChatPicture, index: number, count: number, chatName: string, now = Date.now()): string {
  const parts = [`Picture ${index + 1} of ${count}`]
  const from = pictureFrom(picture, chatName)
  if (from) parts.push(from)
  if (picture.date !== null) parts.push(stamp(picture.date, now))
  return parts.join(', ')
}

/** "3 of 12 · from Forge · Yesterday": the viewer's caption. */
export function pictureCaption(picture: ChatPicture, index: number, count: number, chatName: string, now = Date.now()): string {
  const parts = [`${index + 1} of ${count}`]
  const from = pictureFrom(picture, chatName)
  if (from) parts.push(from)
  if (picture.date !== null) parts.push(stamp(picture.date, now))
  return parts.join(' · ')
}

// MARK: Zoom

export interface PictureZoom {
  scale: number
  x: number
  y: number
}

export const fullSize: PictureZoom = { scale: 1, x: 0, y: 0 }
export const zoomRange = { min: 1, max: 6 }
/** Each + or − step. */
export const zoomStep = 1.5
/** A double click or tap zooms this far in, or back out. */
export const doubleTapScale = 2.5

export const isZoomed = (zoom: PictureZoom) => zoom.scale > 1.001

/** `scale` within its range, the same part of the picture in the middle; at full size it's centred again. */
export function zoomedTo(zoom: PictureZoom, scale: number): PictureZoom {
  const next = Math.min(Math.max(scale, zoomRange.min), zoomRange.max)
  if (next <= 1.001) return fullSize
  // How far it can move grows with the scale, so the move grows with it and stays inside.
  const share = isZoomed(zoom) ? (next - 1) / (zoom.scale - 1) : 0
  return { scale: next, x: zoom.x * share, y: zoom.y * share }
}

export function toggledZoom(zoom: PictureZoom): PictureZoom {
  return isZoomed(zoom) ? fullSize : zoomedTo(zoom, doubleTapScale)
}

/** Moved by `dx`, `dy`, no further than a picture filling `width` × `height` can go before its edge comes in. */
export function movedZoom(zoom: PictureZoom, dx: number, dy: number, width: number, height: number): PictureZoom {
  if (!isZoomed(zoom)) return zoom
  const limitX = (width * (zoom.scale - 1)) / 2
  const limitY = (height * (zoom.scale - 1)) / 2
  return { scale: zoom.scale, x: Math.min(Math.max(zoom.x + dx, -limitX), limitX), y: Math.min(Math.max(zoom.y + dy, -limitY), limitY) }
}
