/** What the Bots are doing, for the menu bar item, the widget and the ⌥Space panel (HermesKit's `Glance`). */
import { chatPreferences } from '@/features/settings/chatPreferences'
import { contactPath } from '@/features/shell/routes'
import type { PanelState } from '@/features/trials/desk'
import type { AppModel } from '@/model/AppModel'
import { isMainBot } from '@/model/contact'
import type { DesktopGlance } from '@shared/desktopTrials'
import { sidebarWaitingRows } from '@/model/sidebar/waiting'

export function panelState(app: AppModel): PanelState {
  const gateway = app.active
  if (!gateway) return { signedIn: false, online: false, bots: [], waiting: [], working: [] }
  const contacts = gateway.orderedContacts
  const path = (id: string) => contactPath(gateway.id, id)
  return {
    signedIn: true,
    online: gateway.isDemo || gateway.onlineLink !== null,
    bots: contacts.map((contact) => ({
      id: contact.id,
      name: contact.name,
      isRoom: contact.kind === 'room',
      isMain: isMainBot(contact),
      ...(contact.tint ? { tint: contact.tint } : {}),
      picture: gateway.pictures.url(contact.id)
    })),
    waiting: sidebarWaitingRows(gateway, chatPreferences.advancedView).map((row) => ({ path: path(row.contact.id), name: row.contact.name, title: row.title })),
    working: contacts.filter((contact) => contact.activity === 'working').map((contact) => ({ path: path(contact.id), name: contact.name, title: `${contact.name} is working` }))
  }
}

export const glanceOf = ({ signedIn, online, waiting, working }: PanelState): DesktopGlance => ({ signedIn, online, waiting, working })
