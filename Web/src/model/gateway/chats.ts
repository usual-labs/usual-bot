/** What each chat and room gets from its gateway's model, and keeping chats attached. */
import { page } from '@/lib/page'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { waitingAsks } from '@/model/chat/botTalk'
import type { ThreadContext } from '@/model/chat/ChatThread'
import { profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { noteChat } from '@/model/plugin'
import type { RoomContext } from '@/model/rooms/RoomThread'
import { isSideChatId } from '@/model/sideChats/sideChat'
import { typedUnencrypted } from '@/model/gateway/unencrypted'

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
    isCatchingUp: () => model.comeBack.isCatchingUp,
    openEnded: () => {
      model.attachChats(true)
      if (id === model.visibleContactId) readBotDeliveries(model)
    },
    earlyEvents: (session) => model.earlyEvents.take(session),
    sidebarChanged: () => (isSideChatId(id) ? model.sideChats.threadChanged(id) : model.sidebarChanged()),
    startsAt: () => model.sideChats.get(id)?.startedAt ?? null,
    alert: (alert) => model.heard(alert, id),
    alertWithdrawn: (alertId) => model.events.emit('alertWithdrawn', alertId),
    chatOpened: (session) => {
      if (!model.isDemo && model.http) void noteChat(model.http, session, isSideChatId(id))
    },
    sent: () => model.events.emit('sent', id),
    outboxChanged: (outbox) => model.drafts.setOutbox(id, outbox),
    isUnencrypted: () => typedUnencrypted(page.reached, model.summary.address),
    gatewayAddress: () => model.summary.address,
    restarter: () => gatewayCheckup(model).restarter
  }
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
 * Asks Hermes which messages to other Bots still wait for an answer, for the chat on screen while it shows
 * one: when it comes on screen or has opened, and after each roster read (`ChatThread.loadBotDeliveries`).
 */
export function readBotDeliveries(model: GatewayModel) {
  const thread = model.visibleContactId === null ? undefined : model.threads.get(model.visibleContactId)
  if (!model.onlineLink || !thread) return
  if (waitingAsks(thread.state.items).size > 0 || thread.botDeliveries?.length) void thread.loadBotDeliveries()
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
  attachSideChats(model, afterOpening, opening)
}

/** The side chats open or at work here, behind the main ones; then a look at which others are at work, once for each connection. */
function attachSideChats(model: GatewayModel, afterOpening: boolean, opening: number) {
  const { sideChats } = model
  opening += [...sideChats.threads.values()].filter((thread) => thread.isOpening).length
  for (const [id, thread] of sideChats.threads) {
    if (opening >= backgroundOpens) return
    if (!thread.needsOpening || (afterOpening && thread.phase === 'failed')) continue
    const contact = sideChats.contact(id)
    if (!contact) continue
    model.openThread(contact)
    opening++
  }
  if (opening === 0 && model.rosterReads > 0) sideChats.lookOnce()
}
