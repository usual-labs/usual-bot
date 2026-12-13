/**
 * Port of HermesKit/Stores/AppModel.swift's `makeThread`, `wireAlerts`, `makeRoom` and
 * `attachChats`: what each chat and room gets from its gateway's model, and keeping chats attached.
 */
import type { ThreadContext } from '@/model/chat/ChatThread'
import { profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { noteChat } from '@/model/plugin'
import type { RoomContext } from '@/model/rooms/RoomThread'
import { isUnencrypted } from '@/model/screen/mediaHub'

/** Chats opening alongside the one on screen; see `attachChats`. */
export const backgroundOpens = 2

export function chatContext(model: GatewayModel, id: string): ThreadContext {
  return {
    gatewayId: model.id,
    isDemo: model.isDemo,
    link: () => model.onlineLink,
    profile: () => {
      const contact = model.contact(id)
      return contact ? profileOf(contact) : id
    },
    wasRead: () => model.readSync.markRead(id),
    openEnded: () => model.attachChats(),
    earlyEvents: (session) => model.earlyEvents.take(session),
    sidebarChanged: () => model.sidebarChanged(),
    alert: (alert) => model.heard(alert, id),
    alertWithdrawn: (alertId) => model.events.emit('alertWithdrawn', alertId),
    chatOpened: (session) => {
      if (!model.isDemo && model.http) void noteChat(model.http, session)
    },
    outboxChanged: (outbox) => model.drafts.setOutbox(id, outbox),
    isUnencrypted: () => promptsUnencrypted(typeof window === 'undefined' ? null : { isSecureContext: window.isSecureContext, origin: window.location.origin }, model.summary.address),
    gatewayAddress: () => model.summary.address
  }
}

/**
 * Whether what you type into a prompt can be read on its way to the gateway. On the web it takes
 * two hops: this browser to our server, then our server to the gateway. The first is private on a
 * secure page (`https`, or this machine) and the second follows the gateway's address; plain `http`
 * off the machine and outside a tunnel on either one can be read.
 */
export function promptsUnencrypted(page: { isSecureContext: boolean; origin: string } | null, gatewayAddress: string): boolean {
  const pageHop = page !== null && !page.isSecureContext && isUnencrypted(page.origin)
  return pageHop || isUnencrypted(gatewayAddress)
}

export function roomContext(model: GatewayModel, id: string): RoomContext {
  return {
    gatewayId: model.id,
    isDemo: model.isDemo,
    link: () => model.onlineLink,
    sidebarChanged: () => model.sidebarChanged(),
    alert: (alert) => model.heard(alert, id),
    alertWithdrawn: (alertId) => model.events.emit('alertWithdrawn', alertId)
  }
}

/**
 * Keeps every Bot's existing Bot Chat attached, so its approvals reach this page and the sidebar
 * shows when it's working. Bots without one get one only when you open them. The chat on screen
 * opens first and the rest after it, `backgroundOpens` at a time: the gateway answers a socket's
 * requests one by one and each open builds an agent, so opening every chat together left the last
 * ones, and the roster read behind them, past their timeout.
 */
export function attachChats(model: GatewayModel) {
  if (!model.onlineLink) return
  const chats = model.contacts.filter((contact) => contact.kind === 'agent' && (contact.chatId !== undefined || model.threads.has(contact.id)))
  const visible = chats.find((contact) => contact.id === model.visibleContactId)
  if (visible) model.openThread(visible)
  // The rest start once it's done (`openEnded`), so it isn't queued behind them.
  if (model.visibleChatIsOpening) return
  const others = chats.filter((contact) => contact.id !== model.visibleContactId)
  let opening = others.filter((contact) => model.threads.get(contact.id)?.isOpening).length
  for (const contact of others) {
    if (opening >= backgroundOpens) break
    if (!model.thread(contact).needsOpening) continue
    model.openThread(contact)
    opening++
  }
}
