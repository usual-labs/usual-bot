/**
 * Port of HermesKit/Stores/AppModel.swift's `makeThread`, `wireAlerts`, `makeRoom` and
 * `attachChats`: what each chat and room gets from its gateway's model, and keeping chats attached.
 */
import { page } from '@/lib/page'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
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
    openEnded: () => model.attachChats(true),
    earlyEvents: (session) => model.earlyEvents.take(session),
    sidebarChanged: () => model.sidebarChanged(),
    alert: (alert) => model.heard(alert, id),
    alertWithdrawn: (alertId) => model.events.emit('alertWithdrawn', alertId),
    chatOpened: (session) => {
      if (!model.isDemo && model.http) void noteChat(model.http, session)
    },
    sent: () => model.events.emit('sent', id),
    outboxChanged: (outbox) => model.drafts.setOutbox(id, outbox),
    isUnencrypted: () => promptsUnencrypted(page.reached, model.summary.address),
    gatewayAddress: () => model.summary.address,
    restarter: () => gatewayCheckup(model).restarter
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
    alertWithdrawn: (alertId) => model.events.emit('alertWithdrawn', alertId),
    sent: () => model.events.emit('sent', id)
  }
}

/**
 * Keeps every Bot's existing Bot Chat attached, so its approvals reach this page and the sidebar
 * shows when it's working. Bots without one get one only when you open them. The chat you're waiting
 * on opens first and the rest after it, `backgroundOpens` at a time: the gateway answers a socket's
 * requests one by one and each open builds an agent, so opening every chat together left the last
 * ones, and the roster read behind them, past their timeout.
 *
 * `afterOpening`: an opening just ended. One the gateway refused is left until the roster is read
 * again: asked for at once, it fails at once, over and over, and the chats behind it never open.
 */
export function attachChats(model: GatewayModel, afterOpening: boolean) {
  if (!model.onlineLink) return
  const mayOpen = (id: string) => !afterOpening || model.threads.get(id)?.phase !== 'failed'
  const chats = model.contacts.filter((contact) => contact.kind === 'agent' && (contact.chatId !== undefined || model.threads.has(contact.id)))
  const awaited = chats.find((contact) => contact.id === model.awaitedChatId)
  if (awaited && mayOpen(awaited.id)) model.openThread(awaited)
  // The rest start once it's done (`openEnded`, `answerFirst`), so it isn't queued behind them.
  if (model.awaitedChatIsBusy) return
  const others = chats.filter((contact) => contact.id !== model.awaitedChatId)
  let opening = others.filter((contact) => model.threads.get(contact.id)?.isOpening).length
  for (const contact of others) {
    if (opening >= backgroundOpens) break
    if (!mayOpen(contact.id) || !model.thread(contact).needsOpening) continue
    model.openThread(contact)
    opening++
  }
}
