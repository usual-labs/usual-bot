/**
 * Port of HermesKit/Stores/AppModel.swift's `sidebarContacts`.
 *
 * Contacts as the sidebar shows them: the roster plus each chat's live activity and unread count.
 * A chat's newest message stands in for the roster's preview and time when it's newer, so the row
 * moves as soon as you send and when the reply comes, not at the next roster read.
 */
import { chatPreferences } from '@/features/settings/chatPreferences'
import { type BackgroundProcess, processesPlainSummary, processesSummary } from '@/model/chat/backgroundProcess'
import { isWorkPreview, steerPreview } from '@/model/chat/gatewayTurn'
import { isHiddenPreview } from '@/model/chat/sidebarSummary'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { snoozesOf } from '@/model/sidebar/snoozes'

/**
 * What a working Bot's row says besides its last message: in the Advanced view its helpers, or
 * between replies the commands it left running; in the Simple view only that it's working in the
 * background, never a command.
 */
export function workingLine(helpers: number, processes: readonly BackgroundProcess[], replying: boolean, advanced: boolean): string | null {
  if (advanced && helpers > 0) return helpers === 1 ? 'A helper working' : `${helpers} helpers working`
  if (processes.length === 0 || replying) return null
  return advanced ? processesSummary(processes) : processesPlainSummary
}

export function sidebarContacts(model: GatewayModel): Contact[] {
  const advanced = chatPreferences.advancedView
  // A command's or helpers' notice, which the Simple view leaves out of the chat and so of its row.
  const hidesWorkPreview = (contact: Contact) => !advanced && contact.preview !== undefined && isWorkPreview(contact.preview)
  const routinesRunning = model.runningRoutineProfiles
  const snoozes = snoozesOf(model)
  return model.contacts.map((listed) => {
    const contact = { ...model.sections.placed(listed) }
    const thread = model.threads.get(contact.id)
    const room = thread ? undefined : model.rooms.get(contact.id)
    if (thread) {
      contact.activity = thread.activity
      contact.unreadCount = thread.unreadCount
      contact.isMarkedUnread = thread.isMarkedUnread
      const summary = thread.sidebar
      const line = summary.line
      const lastActive = contact.lastActive ?? -Infinity
      if (summary.isExchange && line) {
        contact.preview = line.text
        if (line.date !== null && line.date > lastActive) contact.lastActive = line.date
      } else if (
        line &&
        line.date !== null &&
        (line.date > lastActive || (contact.preview !== undefined && isHiddenPreview(summary, contact.preview)) || contact.preview === steerPreview)
      ) {
        contact.preview = line.text
        contact.lastActive = line.date
      }
      // The newest message instead. The row keeps its time and place.
      if (hidesWorkPreview(contact)) contact.preview = summary.line?.text ?? contact.details?.description
      // Not when that would hide a reply you haven't read.
      if (contact.activity === 'working' && contact.unreadCount === 0 && !contact.isMarkedUnread) {
        contact.backgroundWork = workingLine(summary.helpersRunning ?? 0, thread.runningProcesses, summary.isRunning, advanced) ?? undefined
      }
    } else if (room) {
      contact.activity = room.activity
      contact.unreadCount = room.unreadCount
      contact.preview = room.preview ?? contact.preview
    } else if (hidesWorkPreview(contact)) {
      // Never opened here: no message to show, so what a silent reply shows.
      contact.preview = contact.details?.description
    }
    // A routine runs in a session of its own, which no chat here follows.
    if (contact.kind === 'agent' && contact.activity === 'idle' && routinesRunning.has(profileOf(contact))) contact.activity = 'working'
    // A snoozed chat that needs you is back already: `snoozesOf` wakes it right after this.
    const snoozedUntil = snoozes.snoozedUntil(contact.id)
    if (snoozedUntil !== undefined && contact.activity !== 'needsYou') contact.snoozedUntil = snoozedUntil
    const returnedAt = snoozes.returned.get(contact.id)
    if (returnedAt !== undefined) contact.returnedAt = returnedAt
    return contact
  })
}
