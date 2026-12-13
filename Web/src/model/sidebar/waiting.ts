/**
 * Port of UsualUI/QuickMessage/WaitingOnYou.swift's rows: everything across chats and rooms that
 * makes a sidebar dot. Approvals are answered in place, a room reply that stopped partway is tried
 * again in place, and the rest open their chat. The sidebar's "Waiting on you" lists them.
 *
 * Not on the web: people asking to message the Bots on a messaging app (the Mac's pairing rows),
 * since the web has no messaging apps settings to follow them; and a Bot needing you at its
 * computer, which the web's chat doesn't show.
 */
import { waitingDetail } from '@/model/chat/approvalWords'
import type { ApprovalChoice, ApprovalPrompt, SecretPrompt } from '@/model/chat/prompts'
import type { ChatThread } from '@/model/chat/ChatThread'
import { isList } from '@/model/chat/connectionRequest'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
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
  /** The command an approval is for, or what to know before acting. */
  detail?: string
  action: WaitingAction
}

/** ApprovalCard.swift's `heading`: what it wants, by whom. */
export function approvalHeading(_approval: Pick<ApprovalPrompt, 'command'>, agentName: string): string {
  return `${agentName} wants to run a command`
}

/** SecretCards' title, for a row. */
function secretTitle(prompt: SecretPrompt, agentName: string): string {
  return prompt.prompt.kind === 'secret' ? `${agentName} needs a secret` : `${agentName} needs your sudo password`
}

/** Every row, in sidebar order: `contacts` as the sidebar lists them. */
export function waitingRows(model: GatewayModel, contacts: Contact[], advanced: boolean): WaitingRow[] {
  return contacts
    .filter((contact) => contact.activity === 'needsYou')
    .flatMap((contact) => {
      if (contact.kind === 'room') {
        const room = model.rooms.get(contact.id)
        return room ? roomRows(room, contact, model.contacts, advanced) : []
      }
      const thread = model.existingThread(contact.id)
      return thread ? chatRows(thread, contact, advanced) : []
    })
}

function chatRows(thread: ChatThread, contact: Contact, advanced: boolean): WaitingRow[] {
  const name = contact.name
  const rows: WaitingRow[] = thread.approvals.map((approval) => ({
    id: approval.id,
    contact,
    title: approvalHeading(approval, name),
    detail: waitingDetail(approval, advanced),
    action: { kind: 'approve', choices: approval.choices, answer: (choice) => thread.answerApproval(approval, choice) }
  }))
  for (const prompt of thread.questions) rows.push({ id: prompt.id, contact, title: `${name} has a question`, action: { kind: 'open' } })
  for (const prompt of thread.secrets) rows.push({ id: prompt.id, contact, title: secretTitle(prompt, name), action: { kind: 'open' } })
  for (const prompt of thread.vaultPrompts) rows.push({ id: prompt.id, contact, title: `${name} needs you for a sign-in`, action: { kind: 'open' } })
  // Signing in to an app takes its card's steps, so it opens the chat.
  const card = thread.connection
  if (card) rows.push({ id: card.request.id, contact, title: connectTitle(card.request, name), action: { kind: 'open' } })
  return rows
}

function connectTitle(request: Parameters<typeof isList>[0], name: string): string {
  if (isList(request)) return `${name} wants you to connect apps`
  const titles = request.targets.map((target) => target.title)
  return `${name} wants to connect ${new Intl.ListFormat(undefined, { type: 'conjunction' }).format(titles)}`
}

/** A room's: `agents` give each request the face of the Bot asking. In a room the Bot asks, not the room. */
export function roomRows(room: RoomThread, contact: Contact, agents: Contact[], advanced: boolean): WaitingRow[] {
  const approvals: WaitingRow[] = room.approvals.map((approval) => {
    const profile = room.state.member(approval.memberId)?.profile
    const avatar = agents.find((agent) => agent.kind === 'agent' && agent.id === profile)
    const asker = `${room.state.name(approval.memberId)} in ${contact.name}`
    return {
      id: approval.id,
      contact,
      ...(avatar ? { avatar } : {}),
      title: approvalHeading(approval.prompt, asker),
      detail: waitingDetail(approval.prompt, advanced),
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

/**
 * How many things wait on you, for the badge and the tab's title: each request, or one for a chat
 * that needs you with nothing this page has read yet. `counts` leaves out chats whose requests
 * don't notify (`ChatAlertRules.allows`).
 */
export function waitingCount(model: GatewayModel, counts: (id: string) => boolean = () => true): number {
  const contacts = model.sidebarContacts.filter((contact) => contact.activity === 'needsYou' && counts(contact.id))
  const rows = waitingRows(model, contacts, false)
  const withRows = new Set(rows.map((row) => row.contact.id))
  return rows.length + contacts.filter((contact) => !withRows.has(contact.id)).length
}

/** What leads the tab's title: "Scribe needs you", or "3 waiting on you"; `null` for nothing. */
export function waitingLead(model: GatewayModel, counts: (id: string) => boolean = () => true): string | null {
  const contacts = model.sidebarContacts.filter((contact) => contact.activity === 'needsYou' && counts(contact.id) && !model.isShown(contact.id))
  if (!contacts.length) return null
  const rows = waitingRows(model, contacts, false)
  const withRows = new Set(rows.map((row) => row.contact.id))
  const total = rows.length + contacts.filter((contact) => !withRows.has(contact.id)).length
  return total === 1 ? `${contacts[0].name} needs you` : `${total} waiting on you`
}
