/**
 * Port of UsualUI/Contacts/ChatLinking.swift: Copy Link on a chat, a room or a message.
 *
 * Usual Bot Desktop copies the apps' `usualbot://chat/…` link (`model/links/appLink.ts`): its page's
 * own address opens nowhere else. A browser copies the page's address for it
 * (`/g/<gateway>/c/<chat>?row=<row>`, or `?at=<seconds>` for a message the gateway hasn't numbered
 * here yet), as it can't open the apps' links from outside: a page can register only `web+` link
 * types (`registerProtocolHandler`). Either holds IDs and never words, and a click on either in a
 * message opens it here (appLinks.ts).
 */
import { AppWindow, Link } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { announce } from '@/components/announce'
import type { MenuEntry } from '@/components/menu'
import { openInOwnWindow } from '@/features/shell/ownWindows'
import { phoneBreakpoint } from '@/features/shell/navigation'
import { contactPath } from '@/features/shell/routes'
import { registerRowMenu } from '@/features/sidebar/rowMenu'
import { isOwnWindow } from '@/lib/ownWindow'
import { isDesktop } from '@/lib/desktop'
import type { FindEarlier } from '@/model/chat/threadEarlier'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { copiedLink } from '@/model/links/appLink'
import { linkedMessage, messageQuery, messageRefItemId, messageRefOf } from '@/model/links/messageRef'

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

/** The gateway a link is on: its ID on this server, and its address, which the apps' links go by. */
export interface LinkGateway {
  id: string
  summary: { address: string }
}

/** What Copy Link copies here. */
export function linkToCopy(gateway: LinkGateway, contactId: string, item?: TranscriptItem | null): string | null {
  if (!isDesktop) return chatLink(gateway.id, contactId, item)
  const message = item ? messageRefOf(item) : null
  return item && !message ? null : copiedLink(contactId, gateway.summary.address, message)
}

/** Copy Link, said to screen readers. */
export function copyChatLink(gateway: LinkGateway, contactId: string, item?: TranscriptItem | null) {
  const link = linkToCopy(gateway, contactId, item)
  if (!link) return
  void copyText(link).then((copied) => announce(copied ? 'Link copied' : 'Couldn’t copy the link. This browser didn’t allow it.'))
}

/** Open in New Window: the chat in a window of its own (ChatWindow.tsx). */
export function openChatWindow(gatewayId: string, contactId: string) {
  openInOwnWindow(contactPath(gatewayId, contactId))
}

/** Whether the page can open more windows: a phone's layout has none, as on iPhone, and a chat's own window is one. */
function opensWindows(): boolean {
  return typeof window !== 'undefined' && !isOwnWindow() && !window.matchMedia(`(max-width: ${phoneBreakpoint - 0.02}px)`).matches
}

/** ChatLinkItems: Open in New Window (wide only) and Copy Link, for a chat's or room's menus: its sidebar row, the name at its top, and the phone's ⋯. */
export function chatLinkEntries(gateway: LinkGateway, contactId: string): MenuEntry[] {
  const entries: MenuEntry[] = []
  if (opensWindows()) entries.push({ kind: 'item', label: 'Open in New Window', icon: AppWindow, onSelect: () => openChatWindow(gateway.id, contactId) })
  entries.push({ kind: 'item', label: 'Copy Link', icon: Link, onSelect: () => copyChatLink(gateway, contactId) })
  return entries
}

// First in a chat's sidebar menu, as on the Mac.
registerRowMenu(({ gateway, contact }) => chatLinkEntries(gateway, contact.id), { first: true })

/**
 * A message the address links to, once its chat or room holds it: the target for the conversation
 * to jump to, and `taken` to take the link's query off the address once it has. `complete` says the
 * conversation is loaded, so a message still not found is among the older ones, which `reach` loads
 * until it's there, or is gone: `missing` says so then.
 */
export function useLinkedMessage(gatewayId: string, contactId: string, items: readonly TranscriptItem[], options: { complete?: boolean; reach?: FindEarlier; missing?: (text: string) => void } = {}): { target: number | null; taken: () => void } {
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
  const { complete = true, reach, missing } = options
  const missingRef = useRef(missing)
  missingRef.current = missing
  const reachRef = useRef(reach)
  reachRef.current = reach
  useEffect(() => {
    if (!ref || target !== null || !complete) return
    let isOver = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const giveUpSoon = () => {
      timer = setTimeout(() => {
        missingRef.current?.('That message is no longer here.')
        taken.current()
      }, 2500)
    }
    const older = reachRef.current?.((items) => messageRefItemId(ref, items), { since: ref.kind === 'time' ? ref.at : null, stopped: () => isOver })
    if (older) void older.then((found) => found === null && !isOver && giveUpSoon())
    else giveUpSoon()
    return () => {
      isOver = true
      clearTimeout(timer)
    }
  }, [ref, target, complete, gatewayId, contactId])
  return { target, taken: () => taken.current() }
}
