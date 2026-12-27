/**
 * Opens links to the app itself, the web's part of `AppModel.open(_:)`: a `usualbot://` link, or an
 * address of this page's that names a chat, clicked in a message or passed on by Usual Bot Desktop.
 * One that comes while the app is locked, or before you've signed in, waits (`linkInbox`).
 */
import { createElement, type MouseEvent, useEffect } from 'react'
import { toast } from 'sonner'
import { SendToSheet } from '@/features/installed/SendToSheet'
import { useShellNavigation } from '@/features/shell/navigation'
import { contactPath, parseRoute, routeContactId, routeHasPanel } from '@/features/shell/routes'
import { useShell } from '@/features/shell/ShellContext'
import { WaitingSheet } from '@/features/sidebar/WaitingOnYou'
import { appLock } from '@/lib/appLock'
import { gatewayNotAdded, gatewayOfLink, parseAppLink } from '@/model/links/appLink'
import { linkInbox, type OpenedLink } from '@/model/links/linkInbox'
import { messageQuery } from '@/model/links/messageRef'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { gatewaySetups } from '@/model/setup/gatewaySetup'
import { watch } from '@/model/watch/watch'

/** What `href` opens in the app; `null` when it isn't the app's to open. */
export function ownLink(href: string, origin = window.location.origin): OpenedLink | null {
  const link = parseAppLink(href)
  if (link) return link
  try {
    const url = new URL(href)
    if (url.origin !== origin || routeContactId(parseRoute(url.pathname)) === null) return null
    return { kind: 'page', path: url.pathname + url.search }
  } catch {
    return null
  }
}

/** Opens `href` here if it's the app's own. `false` when it's for a browser. */
export function openOwnLink(href: string, from: 'message' | 'system'): boolean {
  const link = ownLink(href)
  if (link) {
    watch('link.opened', { kind: link.kind, from })
    linkInbox.open(link)
  }
  return link !== null
}

/** A click on a link in a message. With a key held for a new tab, the browser has it. */
export function followLink(event: MouseEvent<HTMLAnchorElement>) {
  const { href } = event.currentTarget
  const wantsTab = (event.metaKey || event.ctrlKey || event.shiftKey) && !parseAppLink(href)
  if (!wantsTab && openOwnLink(href, 'message')) event.preventDefault()
}

/** The links that want no gateway: a setup code's, on the connect screen too. */
export function useSetupLinks() {
  const app = useApp()
  const { isLocked } = useModel(appLock)
  useModel(linkInbox)
  useEffect(() => {
    if (isLocked) return
    for (const link of linkInbox.take(({ kind }) => kind === 'setup')) if (link.kind === 'setup') gatewaySetups(app).offerScanned(link.link)
  })
}

/** The rest, once you're signed in. */
export function AppLinksHost({ gateway }: { gateway: GatewayModel }) {
  const app = useApp()
  const shell = useShell()
  const navigation = useShellNavigation()
  const { isLocked } = useModel(appLock)
  useModel(linkInbox)
  useEffect(() => {
    if (isLocked) return
    for (const link of linkInbox.take(({ kind }) => kind !== 'setup')) open(link)
  })
  return null

  function open(link: OpenedLink) {
    const openChat = (id: string) => navigation.openContact(id)
    switch (link.kind) {
      case 'page':
        return navigation.openPath(link.path)
      case 'waiting':
        return shell.showDialog((close) => createElement(WaitingSheet, { gateway, openChat, close }))
      case 'new':
        return shell.showDialog((close) => createElement(SendToSheet, { gateway, item: null, open: openChat, close }))
      case 'chat': {
        const id = gateway.currentId(link.chat)
        // The same link again doesn't add it twice.
        if (link.text !== null && !gateway.drafts.text(id).includes(link.text)) gateway.drafts.append(id, link.text)
        return navigation.openContact(id)
      }
      case 'copied': {
        const on = gatewayOfLink(link, app.signedIn, { id: gateway.id, lists: (chat) => gateway.contact(gateway.currentId(chat)) !== null })
        if (on === null) return void toast(gatewayNotAdded, { duration: 8000 })
        const id = on === gateway.id ? gateway.currentId(link.chat) : link.chat
        // The profile stays open from chat to chat, as it does from the sidebar.
        const panel = !shell.isPhone && routeHasPanel(parseRoute(window.location.pathname))
        return navigation.openPath(contactPath(on, id, { panel }) + (link.message ? `?${messageQuery(link.message)}` : ''))
      }
    }
  }
}
