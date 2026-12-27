/**
 * The page's side of App/AgentNotifications.swift: in-tab alerts for chats that aren't on screen
 * (the Mac's banners while you're in the app), and opening the chat a notification names, switching
 * gateway when it's the other one's. Mounted once by the shell; `notificationCenter` does the rest.
 */
import { useCallback, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { drawBotPicture, pictureLook } from '@/components/avatar/botPicture'
import { openInMain, staysInOwnWindow } from '@/features/shell/ownWindows'
import { contactPath, gatewayPath, routinesPath } from '@/features/shell/routes'
import { isOwnWindow } from '@/lib/ownWindow'
import { bodyLine } from '@/model/notifications/alerts'
import { notificationCenter } from '@/model/notifications/center'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'

/** Names and pictures arrive in bursts as the page opens: one pass after them. */
const keepPicturesMs = 3_000

/** How long an in-tab alert stays. One that needs you stays until it's answered or its chat is opened. */
const alertMs = 6_000

export function NotificationHost() {
  const app = useApp()
  const go = useNavigate()
  // A chat's own window shows only its chat.
  const navigate = useCallback((path: string) => (isOwnWindow() && !staysInOwnWindow(path, window.location.pathname) ? openInMain(path) : void go(path)), [go])
  const center = useModel(notificationCenter(app))
  const model = app.active
  const isPushed = center.device?.isActive === true && !center.device.isDemo

  useEffect(() => {
    center.pictures.draw = drawBotPicture
  }, [center])
  // The service worker shows pushes with the Bots' pictures, which only a page can draw.
  useEffect(() => {
    if (!model || !isPushed) return
    let soon: ReturnType<typeof setTimeout> | null = null
    const keep = () => {
      soon ??= setTimeout(() => {
        soon = null
        void center.pictures.keep(model, pictureLook())
      }, keepPicturesMs)
    }
    keep()
    const offs = [model.subscribe(keep), model.pictures.subscribe(keep)]
    return () => {
      offs.forEach((off) => off())
      if (soon !== null) clearTimeout(soon)
    }
  }, [center, model, isPushed])

  useEffect(() => {
    // The in-tab alerts showing, by gateway and chat, to take down when the chat is read.
    const shown = new Map<string, Set<string>>()
    const key = (gatewayId: string, chat: string) => `${gatewayId}\n${chat}`
    const offs = [
      center.events.on('inTab', ({ gatewayId, contact, alert, words }) => {
        const needsYou = alert.kind === 'needsYou'
        toast(words.title, {
          id: alert.id,
          description: bodyLine(words),
          duration: needsYou ? Infinity : alertMs,
          // Amber, as the sidebar's needs-you dot.
          style: needsYou ? { background: 'var(--needs-you-fill)', color: 'var(--needs-you-ink)' } : undefined,
          action: { label: needsYou ? 'Answer' : 'Open', onClick: () => navigate(alert.inboxResult === undefined ? contactPath(gatewayId, contact.id) : routinesPath(gatewayId, 'inbox')) }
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
      center.events.on('open', ({ gatewayId, chat, inbox }) => {
        if (gatewayId === null) {
          // An older plugin's: with two gateways it could be either one's `default`, so the app just shows.
          const active = app.active
          if (chat && active && app.gateways.length <= 1) navigate(contactPath(active.id, chat))
          return
        }
        // Signed out of it since: there's no chat to open.
        if (!app.signedIn.some((gateway) => gateway.id === gatewayId)) return
        // The address names the gateway, and the shell switches to it.
        navigate(inbox ? routinesPath(gatewayId, 'inbox') : chat ? contactPath(gatewayId, chat) : gatewayPath(gatewayId))
      })
    ]
    return () => offs.forEach((off) => off())
  }, [app, center, navigate])

  return null
}
