/**
 * Everything across chats and rooms that makes a sidebar dot. Approvals are answered in place, a room reply
 * that stopped partway is tried again in place, and the rest open their chat. The sidebar's "Waiting on
 * you" lists them.
 */
import { approvalHeading, plainDescription } from '@/model/chat/approvalWords'
import type { ApprovalChoice, SecretPrompt } from '@/model/chat/prompts'
import type { ChatThread } from '@/model/chat/ChatThread'
import { isList } from '@/model/chat/connectionRequest'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { shownName, type SideChat } from '@/model/sideChats/sideChat'
import type { RoomThread } from '@/model/rooms/RoomThread'

export type WaitingAction =
  /** An approval, answered here. */
  | { kind: 'approve'; choices: ApprovalChoice[]; answer: (choice: ApprovalChoice) => void }
  /** A room reply that stopped partway, started again here. */
  | { kind: 'retry'; retry: () => void }
  /** Anything else, answered in its chat. */
  | { kind: 'open' }

export interface WaitingRow {
  id: string
  contact: Contact
  /** Whose face the row shows when it isn't the chat's: the Bot asking in a room. */
  avatar?: Contact
  title: string
  /** What an approval's command does, or what to know before acting. */
  detail?: string
  action: WaitingAction
  /** The side chat it's in, by its ID. */
  sideChat?: string
}

/** SecretCards' title, for a row. */
function secretTitle(prompt: SecretPrompt, agentName: string): string {
  return prompt.prompt.kind === 'secret' ? `${agentName} needs a secret` : `${agentName} needs your sudo password`
}

/**
 * Every row, in sidebar order: `contacts` as the sidebar lists them. A chat that needs you with
 * nothing this page has read yet (its chat not open here) is one row that opens it.
 */
export function waitingRows(model: GatewayModel, contacts: Contact[]): WaitingRow[] {
  return contacts
    .filter((contact) => contact.activity === 'needsYou')
    .flatMap((contact) => {
      let rows: WaitingRow[] = []
      if (contact.kind === 'room') {
        const room = model.rooms.get(contact.id)
        if (room) rows = roomRows(room, contact, model.contacts)
      } else {
        const thread = model.existingThread(contact.id)
        if (thread) rows = chatRows(thread, contact)
        for (const side of model.sideChats.needingYou(contact.id)) rows.push(...sideChatRows(side.thread, contact, side.chat))
      }
      return rows.length ? rows : [{ id: `chat/${contact.id}`, contact, title: `${contact.name} needs you`, action: { kind: 'open' } }]
    })
}

function chatRows(thread: ChatThread, contact: Contact): WaitingRow[] {
  const name = contact.name
  const rows: WaitingRow[] = thread.approvals.map((approval) => ({
    id: approval.id,
    contact,
    title: approvalHeading(approval, name),
    detail: plainDescription(approval),
    action: { kind: 'approve', choices: approval.choices, answer: (choice) => thread.answerApproval(approval, choice) }
  }))
  for (const prompt of thread.questions) rows.push({ id: prompt.id, contact, title: `${name} has a question`, action: { kind: 'open' } })
  for (const prompt of thread.secrets) rows.push({ id: prompt.id, contact, title: secretTitle(prompt, name), action: { kind: 'open' } })
  for (const prompt of thread.vaultPrompts) rows.push({ id: prompt.id, contact, title: `${name} needs you for a sign-in`, action: { kind: 'open' } })
  // Signing in to an app takes its card's steps, so it opens the chat.
  const card = thread.connection
  if (card) rows.push({ id: card.request.id, contact, title: connectTitle(card.request, name), action: { kind: 'open' } })
  // The step is done on the Bot's computer, which the card in its chat opens.
  const computer = thread.computerAsk
  if (computer) rows.push({ id: computer.id, contact, title: `${name} needs you at its computer`, detail: computer.why, action: { kind: 'open' } })
  return rows
}

/** A side chat's rows are its Bot's, and say which one and open it. */
function sideChatRows(thread: ChatThread, contact: Contact, chat: SideChat): WaitingRow[] {
  const where = `In the side chat “${shownName(chat)}”`
  return chatRows(thread, contact).map((row) => ({ ...row, sideChat: chat.id, detail: row.detail ? `${row.detail} · ${where}` : where }))
}

function connectTitle(request: Parameters<typeof isList>[0], name: string): string {
  if (isList(request)) return `${name} wants you to connect apps`
  const titles = request.targets.map((target) => target.title)
  return `${name} wants to connect ${new Intl.ListFormat(undefined, { type: 'conjunction' }).format(titles)}`
}

/** A room's: `agents` give each request the face of the Bot asking. In a room the Bot asks, not the room. */
export function roomRows(room: RoomThread, contact: Contact, agents: Contact[]): WaitingRow[] {
  const approvals: WaitingRow[] = room.approvals.map((approval) => {
    const profile = room.state.member(approval.memberId)?.profile
    const avatar = agents.find((agent) => agent.kind === 'agent' && agent.id === profile)
    const asker = `${room.state.name(approval.memberId)} in ${contact.name}`
    return {
      id: approval.id,
      contact,
      ...(avatar ? { avatar } : {}),
      title: approvalHeading(approval.prompt, asker),
      detail: plainDescription(approval.prompt),
      action: { kind: 'approve', choices: approval.prompt.choices, answer: (choice) => room.answer(approval, choice) }
    }
  })
  const retries: WaitingRow[] = room.retries.map((taskId) =>
    room.unretryable.has(taskId)
      ? { id: taskId, contact, title: `A reply in ${contact.name} may not have finished`, detail: 'Open the room to dismiss it.', action: { kind: 'open' } }
      : {
          id: taskId,
          contact,
          title: `A reply in ${contact.name} didn’t finish`,
          detail: 'Trying again can repeat work it already did.',
          action: { kind: 'retry', retry: () => room.retry(taskId) }
        }
  )
  return [...approvals, ...retries]
}

/** The sidebar’s rows of what waits on you, in its order. A snoozed chat that needs you is back in the list, so it’s here too. */
export function sidebarWaitingRows(model: GatewayModel): WaitingRow[] {
  return waitingRows(model, model.orderedContacts)
}

/**
 * How many things wait on you, for the sidebar's entry, the badge and the tab's title. `counts`
 * leaves out chats whose requests don't notify (`ChatAlertRules.allows`).
 */
export function waitingCount(model: GatewayModel, counts: (id: string) => boolean = () => true): number {
  return waitingRows(
    model,
    model.sidebarContacts.filter((contact) => counts(contact.id))
  ).length
}

/** What leads the tab's title: "Scribe needs you", or "3 waiting on you"; `null` for nothing, or only the chat on screen. */
export function waitingLead(model: GatewayModel, counts: (id: string) => boolean = () => true): string | null {
  const contacts = model.sidebarContacts.filter((contact) => counts(contact.id) && !model.isOnScreen(contact.id))
  const rows = waitingRows(model, contacts)
  if (!rows.length) return null
  return rows.length === 1 ? `${rows[0].contact.name} needs you` : `${rows.length} waiting on you`
}
