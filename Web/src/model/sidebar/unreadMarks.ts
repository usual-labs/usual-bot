/**
 * Port of UsualUI/Contacts/UnreadMarks.swift: what a picture that stands alone shows for its chat, on
 * its rim and beside its name, and whether the name is bold. The rail puts one mark on the rim: needs
 * you, else the count, else working, else marked unread. A pinned tile puts the count (or the
 * marked-unread dot) beside the name, where a picture's line art can't swallow it, so the rim keeps
 * only the status and both show at once. On a wide layout a name that can't share its line with the
 * count keeps the count on the rim.
 */
import type { Contact } from '@/model/contact'

export interface UnreadMarks {
  rim: 'needsYou' | 'count' | 'working' | 'markedUnread' | null
  besideName: 'count' | 'dot' | null
  nameIsBold: boolean
}

export function unreadMarks({ activity, unreadCount, isMarkedUnread }: Pick<Contact, 'activity' | 'unreadCount' | 'isMarkedUnread'>, countBesideName: boolean): UnreadMarks {
  const unread = unreadCount > 0 ? 'count' : isMarkedUnread ? 'dot' : null
  const rim = activity === 'needsYou' ? 'needsYou' : !countBesideName && unread === 'count' ? 'count' : activity === 'working' ? 'working' : !countBesideName && unread === 'dot' ? 'markedUnread' : null
  return { rim, besideName: countBesideName ? unread : null, nameIsBold: unread !== null }
}
