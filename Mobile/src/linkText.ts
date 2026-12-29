/**
 * What a link into the app asks for. No link sends anything: text it carries goes in the message box, for
 * you to read and send. A copied link holds IDs, never words.
 */
import * as Crypto from 'expo-crypto'
import { linkedMessage, type MessageRef } from '@/model/links/messageRef'

/** As the links people have already. The app's own (Shortcuts, the share sheet) use its bundle ID, which no other app can take. */
export const scheme = 'usualbot'
const ownScheme = 'labs.usual.usualbot'

export type AppLink =
  | { kind: 'chat'; chat: string; text: string | null; gateway: string | null; message: MessageRef | null; name: string | null }
  | { kind: 'new' }
  | { kind: 'waiting' }
  | { kind: 'share' }
  | { kind: 'setup'; address: string; name: string | null }

/** The most a link may put in a message box. */
const longestText = 10_000

export function readLink(link: string): AppLink | null {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return null
  }
  if (![`${scheme}:`, `${ownScheme}:`].includes(url.protocol.toLowerCase())) return null
  const { searchParams: query } = url
  switch (url.hostname.toLowerCase()) {
    case 'share':
      return { kind: 'share' }
    case 'new':
      return { kind: 'new' }
    case 'waiting':
      return { kind: 'waiting' }
    case 'setup': {
      const address = query.get('address')
      return address === null ? null : { kind: 'setup', address, name: query.get('name') }
    }
    case 'chat': {
      const parts = url.pathname.split('/').filter(Boolean)
      // The app's own, from Shortcuts, name the chat in the query.
      const chat = parts.length === 1 ? decodeURIComponent(parts[0]!) : parts.length === 0 ? query.get('chat') : null
      if (!chat) return null
      const text = query.get('text')
      return { kind: 'chat', chat, text: text?.trim() ? text.slice(0, longestText) : null, gateway: query.get('gateway') || null, message: linkedMessage(url.search), name: query.get('name') }
    }
    default:
      return null
  }
}

export function chatLinkText(chat: string, { gateway, message, text }: { gateway?: string; message?: string; text?: string } = {}): string {
  const query = [gateway && `gateway=${encodeURIComponent(gateway)}`, message, text && `text=${encodeURIComponent(text)}`].filter(Boolean).join('&')
  return `${scheme}://chat/${encodeURIComponent(chat)}${query && `?${query}`}`
}

/** A gateway's name in a copied link, the same on every device that reaches it at `address`: the start of a hash of it. */
export async function linkTag(address: string): Promise<string> {
  const { protocol, host, pathname } = new URL(address)
  const normal = `${protocol}//${host.toLowerCase()}${pathname.replace(/\/+$/, '')}`
  return (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, normal)).slice(0, 12)
}
