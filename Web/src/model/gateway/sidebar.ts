/**
 * Port of HermesKit/Stores/AppModel.swift's `sidebarContacts`.
 *
 * Contacts as the sidebar shows them: the roster plus each chat's live activity and unread count.
 * A chat's newest message stands in for the roster's preview and time when it's newer, so the row
 * moves as soon as you send and when the reply comes, not at the next roster read.
 */
import { processesSummary } from '@/model/chat/backgroundProcess'
import { steerPreview } from '@/model/chat/gatewayTurn'
import { isHiddenPreview } from '@/model/chat/sidebarSummary'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { pausesOf } from '@/model/bots/pauses'
import { snoozesOf } from '@/model/sidebar/snoozes'

export function sidebarContacts(model: GatewayModel): Contact[] {
  const routinesRunning = model.runningRoutineProfiles
  const snoozes = snoozesOf(model)
  const pauses = pausesOf(model)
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
      // The row names the commands left running between replies (`AppModel.workingLine`), not
      // when that would hide a reply you haven't read.
      if (contact.activity === 'working' && contact.unreadCount === 0 && !contact.isMarkedUnread && !summary.isRunning) {
        contact.backgroundWork = processesSummary(thread.runningProcesses) ?? undefined
      }
    } else if (room) {
      contact.activity = room.activity
      contact.unreadCount = room.unreadCount
      contact.preview = room.preview ?? contact.preview
    }
    // A routine runs in a session of its own, which no chat here follows.
    if (contact.kind === 'agent' && contact.activity === 'idle' && routinesRunning.has(profileOf(contact))) contact.activity = 'working'
    // A snoozed chat that needs you is back already: `snoozesOf` wakes it right after this.
    const snoozedUntil = snoozes.snoozedUntil(contact.id)
    if (snoozedUntil !== undefined && contact.activity !== 'needsYou') contact.snoozedUntil = snoozedUntil
    const returnedAt = snoozes.returned.get(contact.id)
    if (returnedAt !== undefined) contact.returnedAt = returnedAt
    const pause = contact.kind === 'agent' ? pauses.pause(contact.id) : undefined
    if (pause) contact.pausedSince = pause.since
    return contact
  })
}
