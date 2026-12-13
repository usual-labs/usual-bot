/**
 * The page's side of App/AgentNotifications.swift: in-tab alerts for chats that aren't on screen
 * (the Mac's banners while you're in the app), and opening the chat a notification names, switching
 * gateway when it's the other one's. Mounted once by the shell; `notificationCenter` does the rest.
 */
import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { contactPath, gatewayPath } from '@/features/shell/routes'
import { notificationCenter } from '@/model/notifications/center'
import { useApp } from '@/model/react'

/** How long an in-tab alert stays. One that needs you stays until it's answered or its chat is opened. */
const alertMs = 6_000

export function NotificationHost() {
  const app = useApp()
  const navigate = useNavigate()
  const center = notificationCenter(app)

  useEffect(() => {
    // The in-tab alerts showing, by gateway and chat, to take down when the chat is read.
    const shown = new Map<string, Set<string>>()
    const key = (gatewayId: string, chat: string) => `${gatewayId}\n${chat}`
    const offs = [
      center.events.on('inTab', ({ gatewayId, contact, alert, words }) => {
        const needsYou = alert.kind === 'needsYou'
        toast(words.title, {
          id: alert.id,
          description: words.body,
          duration: needsYou ? Infinity : alertMs,
          // Amber, as the sidebar's needs-you dot.
          style: needsYou ? { background: 'var(--needs-you-fill)', color: 'var(--needs-you-ink)' } : undefined,
          action: { label: needsYou ? 'Answer' : 'Open', onClick: () => navigate(contactPath(gatewayId, contact.id)) }
        })
        const ids = shown.get(key(gatewayId, contact.id)) ?? new Set<string>()
        shown.set(key(gatewayId, contact.id), ids.add(alert.id))
      }),
      center.events.on('withdrawn', (id) => toast.dismiss(id)),
      center.events.on('cleared', ({ gatewayId, contactId }) => {
        for (const [entry, ids] of shown) {
          if (!entry.startsWith(`${gatewayId}\n`) || (contactId !== null && entry !== key(gatewayId, contactId))) continue
          for (const id of ids) toast.dismiss(id)
          shown.delete(entry)
        }
      }),
      center.events.on('open', ({ gatewayId, chat }) => {
        if (gatewayId === null) {
          // An older plugin's: with two gateways it could be either one's `default`, so the app just shows.
          const active = app.active
          if (chat && active && app.gateways.length <= 1) navigate(contactPath(active.id, chat))
          return
        }
        // Signed out of it since: there's no chat to open.
        if (!app.signedIn.some((gateway) => gateway.id === gatewayId)) return
        // The address names the gateway, and the shell switches to it.
        navigate(chat ? contactPath(gatewayId, chat) : gatewayPath(gatewayId))
      })
    ]
    return () => offs.forEach((off) => off())
  }, [app, center, navigate])

  return null
}
