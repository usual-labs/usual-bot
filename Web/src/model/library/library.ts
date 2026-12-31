/**
 * Every file, image and link in the chats and rooms this app holds, newest first. Built from what's
 * loaded: each Bot Chat's history once attached (the offline copy's last messages until then) and each
 * room's log. Chats this app holds only part of are named in `partial`, so the Library can say their
 * older items aren't here. Each chat is read again only from where it grew.
 */
import { parseArtifactDirective } from '@/model/artifacts/artifactDirective'
import { refName, splitAttachments } from '@/model/chat/attachment'
import { isSpeechFile } from '@/model/chat/spokenAudio'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { isWidgetPage, parseWidgetDirective } from '@/model/chat/widgetDirective'
import { type Contact, profileOf } from '@/model/contact'
import type { RoomFile } from '@/model/rooms/roomMessages'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { fold } from '@/model/search/messageSearch'

export type LibraryKind = 'image' | 'file' | 'link'

export type LibraryAuthor = { kind: 'you' } | { kind: 'agent' } | { kind: 'member'; name: string }

export interface LibraryItem {
  /** `contactId#itemId#position`. */
  id: string
  contactId: string
  /** The transcript item that holds it, for Show in Chat. */
  itemId: number
  author: LibraryAuthor
  /** When it was sent, ms; `null` when not known. */
  date: number | null
  kind: LibraryKind
  /** A file's name, or a link's words (its address when it has none). */
  title: string
  /** A link's address, or the file's path on the gateway. */
  address: string
  /** On the web (a link, or an image a Markdown line shows), not the gateway. */
  isWeb: boolean
  /** Whose files a gateway path names: the chat's Bot, or a room reply's author. `null` for a link, or a file whose owner isn't known here. */
  profile: string | null
  /** Set for a file sent with a room's message: the room keeps it (`roomFileData`), not a path. */
  roomFile?: RoomFile
  /** Its place among the items found in the same message, so two in one message differ. */
  position: number
  /** Its name and address folded, for search: worked out once, not on every keystroke. */
  folded: string
}

/** What the Library holds, and what it can't yet. */
export interface LibraryContents {
  /** Newest first; those with no time after, chats in order of last activity. */
  items: LibraryItem[]
  /** Chats and rooms whose older messages aren't in this app, so their older items are missing. */
  partial: string[]
  /** Not connected: only what this app keeps is here. */
  isOffline: boolean
}

/** What it's called on screen: a voice memo's file has only a name its tool gave it. */
export const libraryName = ({ title }: Pick<LibraryItem, 'title'>): string => (isSpeechFile(title) ? 'Voice memo' : title)

/** A link's site, shown under its words. */
export function libraryHost(item: LibraryItem): string | null {
  if (!item.isWeb) return null
  try {
    const host = new URL(item.address).host
    return host.startsWith('www.') ? host.slice(4) : host
  } catch {
    return null
  }
}

/** Whether `query`'s words are all in its name, address or link words, ignoring case and accents. */
export function libraryMatches(item: LibraryItem, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return words.every((word) => item.folded.includes(word))
}

// MARK: - Reading a message

export interface Found {
  kind: LibraryKind
  title: string
  address: string
  isWeb: boolean
}

/** Image types that show as pictures; the same list the chat draws inline. */
const imageExtensions = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'heic', 'tif', 'tiff'])

function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

function file(path: string, fallback: 'image' | 'file' = 'file'): Found {
  const kind = fallback === 'image' || imageExtensions.has(extensionOf(path)) ? 'image' : 'file'
  return { kind, title: path.slice(path.lastIndexOf('/') + 1) || path, address: path, isWeb: false }
}

function unquoted(value: string): string | null {
  let path = value.trim()
  const first = path[0]
  if (first !== undefined && '`"\''.includes(first) && path.length > 1 && path[path.length - 1] === first) path = path.slice(1, -1)
  return path === '' ? null : path
}

/**
 * What a message holds, in the order it names them, each once. `sent`: your message, whose files
 * are its `@image:` and `@file:` lines; a reply's are its `MEDIA:` lines and pages it shows. Both can
 * carry links. Nothing inside a fenced code block counts.
 */
export function scanMessage(text: string, sent: boolean): Found[] {
  const found: Found[] = []
  const split = splitAttachments(text)
  if (sent) for (const ref of split.attachments) found.push({ ...file(ref.path, ref.kind === 'image' ? 'image' : 'file'), title: refName(ref) || ref.path })
  const prose: string[] = []
  let inFence = false
  for (const line of (sent ? split.text : text).split('\n')) {
    const trimmed = line.trim()
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    const media = !sent && trimmed.startsWith('MEDIA:') ? unquoted(trimmed.slice('MEDIA:'.length)) : null
    const widget = !sent && !media ? parseWidgetDirective(trimmed) : null
    if (media) found.push(file(media))
    // A page the Bot runs in the message is a widget, not a file to keep.
    else if (widget) {
      if (!isWidgetPage(widget)) found.push(file(widget.file))
    } else if (sent || parseArtifactDirective(trimmed) === null) prose.push(line)
  }
  found.push(...scanLinks(prose.join('\n')))
  const seen = new Set<string>()
  return found.filter((item) => {
    const key = `${item.isWeb ? 'web' : 'gateway'}:${item.address}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const markdownLink = /(!?)\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g
// Bare addresses: up to a space or a bracket, without the punctuation that ends a sentence.
const bareLink = /\bhttps?:\/\/[^\s<>"'`]+/gi

/** Markdown images and links with their words, then addresses typed out bare. Only web addresses: a `mailto:` or an app's own link isn't something to keep. */
export function scanLinks(text: string): Found[] {
  const found: Found[] = []
  for (const match of text.matchAll(markdownLink)) {
    const address = match[3]
    if (!isWebAddress(address)) continue
    const words = match[2].trim()
    if (match[1] === '!') {
      const name = address.slice(address.lastIndexOf('/') + 1).split(/[?#]/)[0]
      found.push({ kind: 'image', title: words || name || address, address, isWeb: true })
    } else {
      found.push({ kind: 'link', title: words || address, address, isWeb: true })
    }
  }
  // Inline code isn't a link.
  const rest = text.replace(markdownLink, ' ').replace(/`[^`\n]*`/g, ' ')
  for (const match of rest.matchAll(bareLink)) {
    const address = trimEnd(match[0])
    if (isWebAddress(address)) found.push({ kind: 'link', title: address, address, isWeb: true })
  }
  return found
}

/** A sentence's full stop, or a bracket the address sits in, isn't part of it. */
function trimEnd(address: string): string {
  let end = address
  for (;;) {
    const last = end[end.length - 1]
    if (last !== undefined && '.,;:!?*_~'.includes(last)) end = end.slice(0, -1)
    else if ((last === ')' || last === ']') && count(end, last === ')' ? '(' : '[') < count(end, last)) end = end.slice(0, -1)
    else return end
  }
}

function count(text: string, mark: string): number {
  return text.split(mark).length - 1
}

function isWebAddress(address: string): boolean {
  try {
    const url = new URL(address)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.host !== ''
  } catch {
    return false
  }
}

// MARK: - Every chat's items

type EntryAuthor = { kind: 'you' } | { kind: 'agent' } | { kind: 'member'; id: string }

interface Entry {
  itemId: number
  author: EntryAuthor
  date: number | null
  position: number
  found: Found
}

/** Each chat's Library items. A transcript that grew is read only from its last message on (which is read again, in case it was replaced); any other change reads it all again. */
export class LibraryIndex {
  private entries = new Map<string, { count: number; first: number | null; last: number | null; items: Entry[] }>()

  /** `id`'s items, oldest first: from your messages and the Bots' replies, not tool steps. */
  items(id: string, items: readonly TranscriptItem[]): Entry[] {
    const count = items.length
    const first = items[0]?.id ?? null
    const last = items[count - 1]?.id ?? null
    const entry = this.entries.get(id)
    let start = 0
    let found: Entry[] = []
    if (entry) {
      if (entry.count === count && entry.first === first && entry.last === last) return entry.items
      // Grown at the end: the old messages are where they were, the old last one included.
      if (entry.first === first && entry.last !== null && entry.count < count && items[entry.count - 1]?.id === entry.last) {
        start = entry.count - 1
        found = entry.items.filter((item) => item.itemId !== entry.last)
      }
    }
    for (const item of items.slice(start)) {
      const content = item.content
      let author: EntryAuthor
      let text: string
      if (content.kind === 'user') [author, text] = [{ kind: 'you' }, content.text]
      else if (content.kind === 'assistant') [author, text] = [{ kind: 'agent' }, content.text]
      else if (content.kind === 'member') [author, text] = [{ kind: 'member', id: content.id }, content.text]
      else continue
      scanMessage(text, author.kind === 'you').forEach((thing, position) => found.push({ itemId: item.id, author, date: item.date, position, found: thing }))
    }
    this.entries.set(id, { count, first, last, items: found })
    return found
  }

  keepOnly(ids: Set<string>) {
    for (const id of this.entries.keys()) if (!ids.has(id)) this.entries.delete(id)
  }
}

const indexes = new WeakMap<GatewayModel, LibraryIndex>()

function indexOf(model: GatewayModel): LibraryIndex {
  let index = indexes.get(model)
  if (!index) {
    index = new LibraryIndex()
    indexes.set(model, index)
  }
  return index
}

/** Everything in the chats and rooms `model` holds, newest first. Costs a pass over every chat: follow `libraryRevision` to know when to call it again. */
export function libraryContents(model: GatewayModel): LibraryContents {
  const isOnline = model.linkState.isOnline
  const contacts = [...model.contacts].sort((a, b) => (b.lastActive ?? 0) - (a.lastActive ?? 0))
  const index = indexOf(model)
  index.keepOnly(new Set(contacts.map((contact) => contact.id)))
  const items: LibraryItem[] = []
  const partial: string[] = []
  for (const contact of contacts) {
    const held = libraryItems(model, index, contact)
    if (!held) {
      if (contact.kind === 'agent' || isOnline) partial.push(contact.id)
      continue
    }
    items.push(...held.items)
    if (held.partial) partial.push(contact.id)
  }
  const order = new Map(contacts.map((contact, place) => [contact.id, place]))
  items.sort((a, b) => newestFirst(a, b, order))
  return { items, partial, isOffline: !isOnline }
}

/** Newest message first, those without a time last (chats in `order`, by last activity); one message's items in the order it names them. */
function newestFirst(a: LibraryItem, b: LibraryItem, order?: ReadonlyMap<string, number>): number {
  if (a.date !== b.date) return (b.date ?? -Infinity) - (a.date ?? -Infinity)
  if (a.contactId !== b.contactId) return (order?.get(a.contactId) ?? 0) - (order?.get(b.contactId) ?? 0)
  if (a.itemId !== b.itemId) return b.itemId - a.itemId
  return a.position - b.position
}

/** `contact`'s items in transcript order, and whether this app holds only part of its chat; `null` when nothing of it is loaded. */
function libraryItems(model: GatewayModel, index: LibraryIndex, contact: Contact): { items: LibraryItem[]; partial: boolean } | null {
  const thread = contact.kind === 'agent' ? model.threads.get(contact.id) : undefined
  const room = contact.kind === 'room' ? model.room(contact.id) : null
  let transcript: readonly TranscriptItem[]
  let partial = false
  let profile: (author: EntryAuthor) => string | null
  let memberName: (id: string) => string = (id) => id
  if (thread) {
    transcript = thread.state.all
    partial = !thread.hasFullHistory || thread.hasEarlier === true
    // Files you send land in the chat's workspace, which is the Bot's too.
    const own = profileOf(contact)
    profile = () => own
  } else if (room) {
    transcript = room.state.items
    const agents = model.contacts.filter((item) => item.kind === 'agent')
    memberName = (id) => {
      const member = room.state.member(id)
      return agents.find((agent) => member?.profile !== undefined && profileOf(agent) === member.profile)?.name ?? room.state.name(id)
    }
    // A reply's files are in its author's profile; what you sent to a room has no one Bot's.
    profile = (author) => (author.kind === 'member' ? (room.state.member(author.id)?.profile ?? null) : null)
  } else {
    return null
  }
  const items = index.items(contact.id, transcript).map((entry): LibraryItem => {
    const thing = entry.found
    const author: LibraryAuthor = entry.author.kind === 'member' ? { kind: 'member', name: memberName(entry.author.id) } : entry.author
    return {
      id: `${contact.id}#${entry.itemId}#${entry.position}`,
      contactId: contact.id,
      itemId: entry.itemId,
      author,
      date: entry.date,
      kind: thing.kind,
      title: thing.title,
      address: thing.address,
      isWeb: thing.isWeb,
      profile: thing.kind === 'link' || thing.isWeb ? null : profile(entry.author),
      position: entry.position,
      folded: fold(`${thing.title} ${thing.address}`)
    }
  })
  if (room) items.push(...sentWithRoom(contact.id, room.state.files, transcript, memberName))
  return { items, partial }
}

/** After whatever the message's words name, so the two never share an ID. */
const roomFilePosition = 1_000

/** The files sent with a room's messages, yours and its members'. */
function sentWithRoom(contactId: string, files: ReadonlyMap<number, readonly RoomFile[]>, transcript: readonly TranscriptItem[], memberName: (id: string) => string): LibraryItem[] {
  if (files.size === 0) return []
  return transcript.flatMap((item) => {
    const author: LibraryAuthor = item.content.kind === 'member' ? { kind: 'member', name: memberName(item.content.id) } : { kind: 'you' }
    return (files.get(item.id) ?? []).map((file, index): LibraryItem => {
      const position = roomFilePosition + index
      return {
        id: `${contactId}#${item.id}#${position}`,
        contactId,
        itemId: item.id,
        author,
        date: item.date,
        kind: file.kind === 'image' ? 'image' : 'file',
        title: file.name,
        address: file.name,
        isWeb: false,
        profile: null,
        roomFile: file,
        position,
        folded: fold(file.name)
      }
    })
  })
}

/** What one chat's or room's Space has (`SpaceView`): the same items, and each file and link once. */
export interface SpaceContents {
  /** Newest first. */
  items: LibraryItem[]
  /** Older messages aren't in this app, so what's in them is missing. */
  isPartial: boolean
  /** The chat's being read, and nothing's here yet. */
  isLoading: boolean
}

/** Follow `libraryRevision` with the contact to know when to call it again. */
export function spaceContents(model: GatewayModel, contact: Contact): SpaceContents {
  const held = libraryItems(model, indexOf(model), contact)
  if (!held) return { items: [], isPartial: false, isLoading: false }
  const seen = new Set<string>()
  const items = held.items.sort((a, b) => newestFirst(a, b)).filter((item) => {
    const key = item.roomFile?.attachmentId ?? [item.isWeb, item.profile, item.address].join('\n')
    return !seen.has(key) && seen.add(key)
  })
  const chat = model.threads.get(contact.id) ?? model.room(contact.id)
  return { items, isPartial: held.partial, isLoading: items.length === 0 && chat?.phase === 'loading' }
}

/**
 * Changes whenever `libraryContents` would, or with `only`, that chat's `spaceContents`: each chat's and
 * room's size and ends, and whether it's loaded whole. Touches no message, so a view can follow it on every
 * change and rebuild only when it moves.
 */
export function libraryRevision(model: GatewayModel, only?: Contact): string {
  const parts: unknown[] = [model.linkState.isOnline]
  for (const contact of only ? [only] : model.contacts) {
    parts.push(contact.id, contact.name)
    const thread = contact.kind === 'agent' ? model.threads.get(contact.id) : undefined
    const room = contact.kind === 'room' ? model.room(contact.id) : null
    const items = thread?.state.all ?? room?.state.items
    if (items) parts.push(items.length, items[0]?.id, items[items.length - 1]?.id, thread?.hasFullHistory, thread?.hasEarlier, thread?.transcriptLoad, room?.state.files.size)
    if (only) parts.push(thread?.phase ?? room?.phase)
  }
  return JSON.stringify(parts)
}
