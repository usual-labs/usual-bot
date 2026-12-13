/**
 * Port of HermesKit/Stores/ChatLink.swift, AppModel+ChatLinks.swift and UsualUI/Contacts/ChatLinking.swift,
 * for a page: Copy Link on a chat, a room or a message gives the page's own address for it
 * (`/g/<gateway>/c/<chat>?row=<row>`, or `?at=<seconds>` for a message the gateway hasn't numbered
 * here yet), and opening that address goes there, to the message. Like the apps' links it holds IDs
 * and never words, so it can't leak a conversation, and it opens only where this deployment is
 * signed in to that gateway.
 *
 * The apps' `usualbot://chat/…` links can't open the web: a page can register only `web+` link
 * types (`registerProtocolHandler`), so `usualbot:` stays the apps'. A link copied here is an
 * ordinary web address, which the apps don't open either.
 *
 * Open in New Window is ChatWindow.swift's: the chat in a browser window of its own, at the size of
 * the Mac's chat windows, which is narrow enough for the page to show the chat alone.
 */
import { AppWindow, Link } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { announce } from '@/components/announce'
import type { MenuEntry } from '@/components/menu'
import { phoneBreakpoint } from '@/features/shell/navigation'
import { contactPath } from '@/features/shell/routes'
import { registerRowMenu } from '@/features/sidebar/rowMenu'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

/** Which message a link names: the gateway's row for it, or, for one that arrived live and has no row here yet, when it was said (ms). Item IDs start again each time a chat loads, so neither is one. */
export type MessageRef = { kind: 'row'; row: number } | { kind: 'time'; at: number }

/** How far apart this browser's time for a live message and the gateway's time for it after a reload can be, and still be the same message. */
export const timeSlackMs = 90_000

/** A message a link can name: what you, a Bot, a room member, a routine or a background task said; not tool lines or notices. */
export function isLinkable(item: TranscriptItem): boolean {
  return ['user', 'assistant', 'member', 'routine', 'background'].includes(item.content.kind)
}

/** `item`'s reference; `null` for what isn't a message, or has neither row nor time. */
export function messageRefOf(item: TranscriptItem): MessageRef | null {
  if (!isLinkable(item)) return null
  if (item.rowId !== null) return { kind: 'row', row: item.rowId }
  if (item.date !== null) return { kind: 'time', at: item.date }
  return null
}

/** The item `ref` names among `items`; `null` when that message isn't loaded here. */
export function messageRefItemId(ref: MessageRef, items: readonly TranscriptItem[]): number | null {
  if (ref.kind === 'row') {
    for (let index = items.length - 1; index >= 0; index--) if (items[index].rowId === ref.row) return items[index].id
    return null
  }
  let best: { id: number; gap: number } | null = null
  for (const item of items) {
    if (!isLinkable(item) || item.date === null) continue
    const gap = Math.abs(item.date - ref.at)
    if (gap <= timeSlackMs && (best === null || gap < best.gap)) best = { id: item.id, gap }
  }
  return best?.id ?? null
}

/** The query a link adds for its message. */
export function messageQuery(ref: MessageRef): string {
  return ref.kind === 'row' ? `row=${ref.row}` : `at=${(ref.at / 1000).toFixed(3)}`
}

/** The message a link's query names, if any. */
export function linkedMessage(search: string): MessageRef | null {
  const query = new URLSearchParams(search)
  const row = query.get('row')
  if (row !== null && /^\d+$/.test(row.trim())) return { kind: 'row', row: Number(row) }
  const at = Number(query.get('at'))
  if (query.get('at') !== null && Number.isFinite(at) && at > 0) return { kind: 'time', at: Math.round(at * 1000) }
  return null
}

/** The page's address for a chat or room, or a message in it; `null` for an item a link can't name. */
export function chatLink(gatewayId: string, contactId: string, item?: TranscriptItem | null, origin = window.location.origin): string | null {
  const ref = item ? messageRefOf(item) : null
  if (item && !ref) return null
  const path = contactPath(gatewayId, contactId)
  return `${origin}${path}${ref ? `?${messageQuery(ref)}` : ''}`
}

/** Puts `text` on the clipboard. A page on plain http has no clipboard API, so it falls back to the old way there. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Refused: try the old way.
  }
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.appendChild(field)
  const focused = document.activeElement as HTMLElement | null
  field.select()
  let copied: boolean
  try {
    copied = document.execCommand('copy')
  } catch {
    copied = false
  }
  field.remove()
  focused?.focus?.()
  return copied
}

/** Copy Link: the chat's or the message's address, said to screen readers. */
export function copyChatLink(gatewayId: string, contactId: string, item?: TranscriptItem | null) {
  const link = chatLink(gatewayId, contactId, item)
  if (!link) return
  void copyText(link).then((copied) => announce(copied ? 'Link copied' : 'Couldn’t copy the link. This browser didn’t allow it.'))
}

/** The Mac's chat windows open at 620 by 760: narrow enough for the page to lay the chat out alone. */
const windowSize = { width: 620, height: 760 }

/** Open in New Window: the chat in a browser window of its own. */
export function openChatWindow(gatewayId: string, contactId: string) {
  const { width, height } = windowSize
  const left = Math.max(0, window.screenX + 60)
  const top = Math.max(0, window.screenY + 60)
  window.open(contactPath(gatewayId, contactId), '_blank', `popup,width=${width},height=${height},left=${left},top=${top}`)
}

/** Whether the page is laid out wide now: a phone's layout has no windows to open, as on iPhone, and a chat's own window is laid out as a phone's. */
function isWide(): boolean {
  return typeof window !== 'undefined' && !window.matchMedia(`(max-width: ${phoneBreakpoint - 0.02}px)`).matches
}

/** ChatLinkItems: Open in New Window (wide only) and Copy Link, for a chat's or room's menus: its sidebar row, the name at its top, and the phone's ⋯. */
export function chatLinkEntries(gatewayId: string, contactId: string): MenuEntry[] {
  const entries: MenuEntry[] = []
  if (isWide()) entries.push({ kind: 'item', label: 'Open in New Window', icon: AppWindow, onSelect: () => openChatWindow(gatewayId, contactId) })
  entries.push({ kind: 'item', label: 'Copy Link', icon: Link, onSelect: () => copyChatLink(gatewayId, contactId) })
  return entries
}

// First in a chat's sidebar menu, as on the Mac.
registerRowMenu(({ gateway, contact }) => chatLinkEntries(gateway.id, contact.id), { first: true })

/**
 * A message the address links to, once its chat or room holds it: the target for the conversation
 * to jump to, and `taken` to take the link's query off the address once it has. `complete` says the
 * conversation is loaded as far as it will be, so a message still not found isn't there: `missing`
 * says so then.
 */
export function useLinkedMessage(gatewayId: string, contactId: string, items: readonly TranscriptItem[], options: { complete?: boolean; missing?: (text: string) => void } = {}): { target: number | null; taken: () => void } {
  const location = useLocation()
  const navigate = useNavigate()
  const ref = useMemo(() => linkedMessage(location.search), [location.search])
  const target = ref ? messageRefItemId(ref, items) : null
  const taken = useRef(() => {})
  taken.current = () => {
    const query = new URLSearchParams(location.search)
    query.delete('row')
    query.delete('at')
    const rest = query.toString()
    navigate(location.pathname + (rest ? `?${rest}` : ''), { replace: true, state: location.state })
  }
  // A long chat may still be loading its older messages: a moment's grace before saying it isn't here.
  const { complete = true, missing } = options
  const missingRef = useRef(missing)
  missingRef.current = missing
  useEffect(() => {
    if (!ref || target !== null || !complete) return
    const timer = setTimeout(() => {
      missingRef.current?.('That message is no longer here.')
      taken.current()
    }, 2500)
    return () => clearTimeout(timer)
  }, [ref, target, complete, gatewayId, contactId])
  return { target, taken: () => taken.current() }
}
