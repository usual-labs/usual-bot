/**
 * Port of the badges in UsualUI/Contacts/ContactRow.swift: `AvatarBadge`, `ContactIndicator`,
 * `UnreadDot`, `NeedsYouDot` and `WorkingDot`.
 */
import type { Contact } from '@/model/contact'
import { cn } from '@/lib/utils'
import './avatar.css'

/** Marked unread, which has no count: Hermes keeps only that it's unread, not how much. */
export function UnreadDot({ ringed = false }: { ringed?: boolean }) {
  return <span role="img" aria-label="Unread" className={cn('inline-block size-3 shrink-0 rounded-full bg-primary', ringed && 'border-2 border-window')} />
}

/** A Bot is waiting on you. A dot, so the preview keeps its room. */
export function NeedsYouDot() {
  return <span role="img" aria-label="Needs you" className="inline-block size-3 shrink-0 rounded-full border-2 border-window bg-needs-you-ink" />
}

/** A Bot is at work, the badge's form of `StatusDot`. */
export function WorkingDot() {
  return (
    <span role="img" aria-label="Working" className="relative inline-block size-3 shrink-0">
      <span className="working-pulse bg-online" />
      <span className="absolute inset-0 rounded-full border-2 border-window bg-online" />
    </span>
  )
}

/**
 * The badge on an avatar that stands alone, in the rail and on a pinned chat: an amber dot when the
 * Bot needs you, the unread count, a green dot while it works, or a plain dot when the chat was
 * marked unread. The count wins over working, and sends out the working ring meanwhile.
 */
export function AvatarBadge({ contact }: { contact: Contact }) {
  if (contact.activity === 'needsYou') return <NeedsYouDot />
  if (contact.unreadCount > 0) {
    return (
      <span className="relative inline-flex">
        {contact.activity === 'working' && <span className="working-pulse bg-online" />}
        <span className="relative inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-window bg-primary px-1 text-[10.5px] leading-none font-semibold text-primary-foreground tabular-nums">
          {contact.unreadCount}
        </span>
      </span>
    )
  }
  if (contact.activity === 'working') return <WorkingDot />
  if (contact.isMarkedUnread) return <UnreadDot ringed />
  return null
}

/** A dot for "needs you", or else the unread count, or a plain dot for a chat marked unread: on a row, and on a folded section for the rows it hides. */
export function ContactIndicator({ needsYou, unreadCount, isMarkedUnread = false }: { needsYou: boolean; unreadCount: number; isMarkedUnread?: boolean }) {
  if (needsYou) return <NeedsYouDot />
  if (unreadCount > 0) {
    return (
      <span
        aria-label={`${unreadCount} unread`}
        className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[11.5px] leading-none font-semibold text-primary-foreground tabular-nums"
      >
        {unreadCount}
      </span>
    )
  }
  if (isMarkedUnread) return <UnreadDot />
  return null
}
