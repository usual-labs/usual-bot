/**
 * Port of HermesKit/Stores/BotPictures.swift.
 *
 * Bots' own pictures, set in the official app or here (uploaded or generated) and read from the
 * gateway with `profiles.get_asset`, which answers with a data URL: Hermes has no HTTP route for
 * them, so `url(id)` is that data URL, ready for an `<img src>`. A Bot without one keeps the
 * character the app draws for it.
 */
import type { RPC } from '@/gateway/rpc'
import { type Contact, profileOf } from '@/model/contact'
import { Observable } from '@/model/observable'

/** A picture as last read: what the offline copy keeps. */
export interface StoredPicture {
  revision: number
  /** A `data:image/…;base64,…` URL. */
  data: string
}

export class BotPictures extends Observable {
  private stored = new Map<string, StoredPicture>()
  /**
   * The revision this connection last asked the gateway about, by contact ID, so the roster's read
   * every few seconds asks again only when a Bot's look changed.
   */
  private checked = new Map<string, number>()
  private checkedOn: number | null = null

  /** The picture to show for a Bot, or `null` to draw its character. */
  url(contactId: string): string | null {
    return this.stored.get(contactId)?.data ?? null
  }

  /** Everything held, for the offline copy. */
  get all(): Record<string, StoredPicture> {
    return Object.fromEntries(this.stored)
  }

  /**
   * Reads the pictures of `contacts` this connection hasn't read at their current revision, in the
   * background, and forgets the pictures of Bots that no longer have one. A new connection
   * (`connection` moved) reads them all once more, which catches a picture changed without a new revision.
   */
  refresh(contacts: Contact[], rpc: RPC, connection: number) {
    if (this.checkedOn !== connection) {
      this.checkedOn = connection
      this.checked.clear()
    }
    const pictures = new Map(contacts.map((contact) => [contact.id, contact.picture]))
    let dropped = false
    for (const id of [...this.stored.keys()]) {
      if (!pictures.get(id)) {
        this.stored.delete(id)
        dropped = true
      }
    }
    if (dropped) this.changed()
    for (const contact of contacts) {
      const picture = contact.picture
      if (!picture || this.checked.get(contact.id) === picture.revision) continue
      this.checked.set(contact.id, picture.revision)
      void this.load(contact.id, profileOf(contact), picture.revision, picture.isPhoto, rpc)
    }
  }

  restore(saved: Record<string, StoredPicture>) {
    this.stored = new Map(Object.entries(saved).filter(([, picture]) => typeof picture?.data === 'string'))
    this.changed()
  }

  /** A picture just saved from this app, shown before the gateway is read again. */
  show(data: string, contactId: string) {
    this.stored.set(contactId, { revision: -1, data })
    this.checked.set(contactId, -1)
    this.changed()
  }

  /** The picture of a Bot the gateway renamed, under its new ID. */
  move(old: string, next: string) {
    const picture = this.stored.get(old)
    if (picture) {
      this.stored.delete(old)
      this.stored.set(next, picture)
      this.changed()
    }
    this.checked.delete(old)
  }

  forget(contactId: string) {
    this.checked.delete(contactId)
    if (this.stored.delete(contactId)) this.changed()
  }

  clear() {
    this.stored.clear()
    this.checked.clear()
    this.checkedOn = null
    this.changed()
  }

  private async load(id: string, profile: string, revision: number, isPhoto: boolean, rpc: RPC) {
    let result: { found?: boolean; data?: unknown } | null
    try {
      result = await rpc.request<{ found?: boolean; data?: unknown }>('profiles.get_asset', { name: profile, asset: 'avatar' })
    } catch {
      // A failed read waits for the next revision or connection rather than retrying every read.
      return
    }
    if (this.checked.get(id) !== revision) return
    const data = typeof result?.data === 'string' ? result.data : null
    if (result?.found !== true || !data || !/^data:image\/(png|jpeg|webp);base64,/i.test(data) || (!isPhoto && isDrawnFace(data))) {
      if (this.stored.delete(id)) this.changed()
      return
    }
    if (this.stored.get(id)?.data === data) return
    this.stored.set(id, { revision, data })
    this.changed()
  }
}

/**
 * The official app keeps a 160 × 160 PNG still of its drawn face as the avatar for its own use;
 * uploads and generated pictures are 256 px. Such a still isn't a picture the user chose.
 */
export function isDrawnFace(dataURL: string): boolean {
  const comma = dataURL.indexOf(',')
  if (comma < 0) return false
  let bytes: Uint8Array
  try {
    // 32 base64 characters are 24 bytes: the signature and the header's width and height.
    const head = atob(dataURL.slice(comma + 1, comma + 33))
    bytes = Uint8Array.from(head, (character) => character.charCodeAt(0))
  } catch {
    return false
  }
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (bytes.length < 24 || !signature.every((byte, index) => bytes[index] === byte)) return false
  const uint32 = (offset: number) => ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0
  return uint32(16) === 160 && uint32(20) === 160
}
