/**
 * In-window alerts for chats that aren't on screen, and opening the chat a notification names,
 * switching gateway when it's the other one's. Mounted once by the shell; `notificationCenter` does the rest.
 */
import { useCallback, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { drawBotPicture } from '@/components/avatar/botPicture'
import { ChatPopup } from '@/features/notifications/ChatPopup'
import { openInMain, staysInOwnWindow } from '@/features/shell/ownWindows'
import { contactPath, gatewayPath, routinesPath } from '@/features/shell/routes'
import { isOwnWindow } from '@/lib/ownWindow'
import { notificationCenter } from '@/model/notifications/center'
import { useModel } from '@/model/observable'
import { AppProvider, useApp } from '@/model/react'

/** How long an in-window alert stays. One that needs you stays until it's answered or its chat is opened. */
const alertMs = 6_000

export function NotificationHost() {
  const app = useApp()
  const go = useNavigate()
  // A chat's own window shows only its chat.
  const navigate = useCallback((path: string) => (isOwnWindow() && !staysInOwnWindow(path, window.location.pathname) ? openInMain(path) : void go(path)), [go])
  const center = useModel(notificationCenter(app))

  useEffect(() => {
    center.pictures.draw = drawBotPicture
  }, [center])
  useEffect(() => {
    // The in-window alerts showing, by gateway and chat, to take down when the chat is read.
    const shown = new Map<string, Set<string>>()
    const key = (gatewayId: string, chat: string) => `${gatewayId}\n${chat}`
    const offs = [
      center.events.on('inTab', ({ gatewayId, contact, alert, words }) => {
        const needsYou = alert.kind === 'needsYou'
        const close = () => void toast.dismiss(alert.id)
        const open = () => {
          close()
          navigate(alert.inboxResult === undefined ? contactPath(gatewayId, contact.id) : routinesPath(gatewayId, 'inbox'))
        }
        const members = contact.memberIds.flatMap((id) => app.active?.contact(id) ?? [])
        toast.custom(
          // The toaster is outside the app's provider.
          () => (
            <AppProvider app={app}>
              <ChatPopup contact={contact} members={members} words={words} needsYou={needsYou} onOpen={open} onClose={close} />
            </AppProvider>
          ),
          { id: alert.id, duration: needsYou ? Infinity : alertMs }
        )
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
          // An older plugin’s: with several gateways it could be either one's `default`, so the app just shows.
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
