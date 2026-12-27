/**
 * Port of HermesKit/Stores/AppLink.swift, ChatLink.swift and AppModel+ChatLinks.swift: what a
 * `usualbot://` link asks for. Copy Link makes them, people write their own (the user guide has the
 * forms), and a click on one in a message opens it here.
 *
 * No link sends anything: text one carries goes into the message box, for you to read and send. A
 * copied link holds IDs and a hash of the gateway's address, never words, and works only where you're
 * signed in to that gateway.
 */
import { linkedMessage, messageQuery, type MessageRef } from '@/model/links/messageRef'
import { sha256Hex } from '@/model/rooms/sha256'

export type AppLink =
  /** `usualbot://chat/<id>`, or `…?text=…`: opens a chat or room, with the text in its message box. */
  | { kind: 'chat'; chat: string; text: string | null }
  /** `usualbot://chat/<id>?gateway=…&row=…`: copied from a chat or a message. `gateway` is its tag (`linkTag`); links from before there were tags have none. */
  | { kind: 'copied'; chat: string; message: MessageRef | null; gateway: string | null }
  /** `usualbot://new`: choose who to write to. */
  | { kind: 'new' }
  /** `usualbot://waiting`: Waiting on you. */
  | { kind: 'waiting' }
  /** `usualbot://setup?address=…`: add a gateway, after asking. `link` is for `readSetupCode`. */
  | { kind: 'setup'; link: string }

/** The most a link may put in a message box. A link is easy to make, and the box isn't meant to take a document from one. */
export const linkTextLimit = 10_000

/** Usual Bot Desktop's own link type, registered while the Mac app has `usualbot:`. */
const schemes = ['usualbot:', 'usualbotdesktop:']

export function parseAppLink(address: string): AppLink | null {
  let url: URL
  try {
    url = new URL(address.trim())
  } catch {
    return null
  }
  if (!schemes.includes(url.protocol.toLowerCase())) return null
  // Where the browser doesn't know the scheme, the host is in the path: `//chat/forge`.
  const [host, ...path] = (url.host + url.pathname).replace(/^\/\//, '').split('/')
  switch (host.toLowerCase()) {
    case 'new':
      return { kind: 'new' }
    case 'waiting':
      return { kind: 'waiting' }
    case 'setup':
      return url.searchParams.get('address') === null ? null : { kind: 'setup', link: `usualbot://setup${url.search}` }
    case 'chat': {
      const chat = path.length === 1 ? decoded(path[0]) : ''
      if (chat === '') return null
      const gateway = url.searchParams.get('gateway')?.trim() || null
      const message = linkedMessage(url.search)
      if (gateway !== null || message !== null) return { kind: 'copied', chat, message, gateway }
      return { kind: 'chat', chat, text: prefill(url.searchParams.get('text')) }
    }
    default:
      return null
  }
}

function decoded(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

/** Text worth putting in a box: not blank, and cut at `linkTextLimit`. */
function prefill(text: string | null): string | null {
  if (text === null || text.trim() === '') return null
  return text.length > linkTextLimit ? text.slice(0, linkTextLimit) : text
}

/** A room's ID keeps its colon, as the apps write it. */
const chatPart = (chat: string) => encodeURIComponent(chat).replace(/%3A/g, ':')

/** Copy Link's address for a chat, or a message in it. */
export function copiedLink(chat: string, gatewayAddress: string, message: MessageRef | null = null): string {
  return `usualbot://chat/${chatPart(chat)}?gateway=${linkTag(gatewayAddress)}${message ? `&${messageQuery(message)}` : ''}`
}

/**
 * The gateway's name in a link: the first 12 hex digits of an unsalted hash of its address. It
 * doesn't spell the address out, but it doesn't hide it either: an IP address is found again from
 * the tag by trying every one. Another device knows it only if it signed in at the same address.
 */
export function linkTag(address: string): string {
  const [, scheme, host, rest] = /^([a-z][a-z\d+.-]*:\/\/)([^/?#]*)(.*)$/i.exec(address.trim()) ?? [null, '', '', address.trim()]
  return sha256Hex(scheme.toLowerCase() + host.toLowerCase() + rest.replace(/\/+$/, '')).slice(0, 12)
}

export const gatewayNotAdded = 'That link is for a gateway that isn’t added on this device.'

/**
 * The gateway a copied link opens on, of those signed in here; `null` when it isn't one of them.
 * No tag matches when the gateway in use is the same one reached at another address (`localhost`
 * here, a tailnet address on the device that copied it): so the chat is tried here when there's one
 * gateway, or when this one lists the chat.
 */
export function gatewayOfLink(link: { chat: string; gateway: string | null }, signedIn: ReadonlyArray<{ id: string; address: string }>, active: { id: string; lists: (chat: string) => boolean }): string | null {
  if (link.gateway === null) return active.id
  // The one in use first, should two be at the same address.
  const tagged = signedIn.filter((gateway) => linkTag(gateway.address) === link.gateway).map(({ id }) => id)
  if (tagged.length > 0) return tagged.includes(active.id) ? active.id : tagged[0]
  return signedIn.length < 2 || active.lists(link.chat) ? active.id : null
}

/** A run of `text`: a link to open here, or words. */
export interface AppLinkPart {
  text: string
  isLink: boolean
}

/** `text` split at the `usualbot://` links in it. A full stop or comma after one ends the sentence, not the link. */
export function appLinkParts(text: string): AppLinkPart[] {
  if (!/usualbot(?:desktop)?:\/\//i.test(text)) return [{ text, isLink: false }]
  const parts: AppLinkPart[] = []
  let last = 0
  for (const match of text.matchAll(/\busualbot(?:desktop)?:\/\/[^\s<>"'`)\]]+/gi)) {
    const link = match[0].replace(/[.,;:!?]+$/, '')
    if (parseAppLink(link) === null) continue
    if (match.index > last) parts.push({ text: text.slice(last, match.index), isLink: false })
    parts.push({ text: link, isLink: true })
    last = match.index + link.length
  }
  if (last < text.length || parts.length === 0) parts.push({ text: text.slice(last), isLink: false })
  return parts
}
