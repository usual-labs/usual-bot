/**
 * What the Bots are doing, for the menu bar item, the widget and the ⌥Space panel, and the answers given
 * there.
 */
import { chatPreferences } from '@/features/settings/chatPreferences'
import { contactPath } from '@/features/shell/routes'
import type { PanelState } from '@/features/desk/desk'
import type { AppModel } from '@/model/AppModel'
import { isMainBot } from '@/model/contact'
import { sidebarWaitingRows, type WaitingRow } from '@/model/sidebar/waiting'
import type { DesktopGlance, DesktopWaitingAnswer, DesktopWaitingRow } from '@shared/desktopMac'

export function panelState(app: AppModel): PanelState {
  const gateway = app.active
  if (!gateway) return { signedIn: false, online: false, gateway: null, isDemo: false, bots: [], waiting: [], working: [] }
  const contacts = gateway.orderedContacts
  const path = (id: string) => contactPath(gateway.id, id)
  return {
    signedIn: true,
    online: gateway.isDemo || gateway.onlineLink !== null,
    gateway: gateway.id,
    isDemo: gateway.isDemo,
    bots: contacts.map((contact) => ({
      id: contact.id,
      path: path(contact.id),
      name: contact.name,
      isRoom: contact.kind === 'room',
      isMain: isMainBot(contact),
      ...(contact.tint ? { tint: contact.tint } : {}),
      ...(contact.details?.description ? { about: contact.details.description } : {}),
      ...(contact.kind === 'room' ? { members: contact.memberIds } : {}),
      picture: gateway.pictures.url(contact.id)
    })),
    waiting: sidebarWaitingRows(gateway, chatPreferences.advancedView).map((row) => handedRow(row, path(row.contact.id))),
    working: contacts.filter((contact) => contact.activity === 'working').map((contact) => ({ chat: contact.id, path: path(contact.id), name: contact.name, title: `${contact.name} is working` }))
  }
}

const handedRow = ({ id, contact, title, detail, isCommand, action }: WaitingRow, path: string): DesktopWaitingRow => ({ id, chat: contact.id, path, name: contact.name, title, ...(detail && { detail }), ...(isCommand && { isCommand }), action: action.kind })

export const glanceOf = ({ signedIn, online, waiting, working }: PanelState): DesktopGlance => ({ signedIn, online, waiting, working })

/** Answers what waits, as its row in the sidebar does. `false` when it was answered somewhere else meanwhile. */
export function answerWaiting(app: AppModel, { id, choice }: DesktopWaitingAnswer): boolean {
  const row = app.active && sidebarWaitingRows(app.active, false).find((candidate) => candidate.id === id)
  if (row?.action.kind === 'approve' && choice !== 'retry') row.action.answer(choice)
  else if (row?.action.kind === 'retry' && choice === 'retry') row.action.retry()
  else return false
  return true
}
