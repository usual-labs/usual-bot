/**
 * Port of the badges in UsualUI/Contacts/ContactRow.swift: `AvatarBadge`, `ContactIndicator`,
 * `UnreadDot`, `NeedsYouDot` and `WorkingDot`.
 */
import type { Contact } from '@/model/contact'
import { unreadMarks } from '@/model/sidebar/unreadMarks'
import { cn } from '@/lib/utils'
import './avatar.css'

/** Marked unread, which has no count: Hermes keeps only that it's unread, not how much. */
export function UnreadDot({ ringed = false, size = 12 }: { ringed?: boolean; size?: number }) {
  return <span role="img" aria-label="Unread" className={cn('inline-block shrink-0 rounded-full bg-primary', ringed && 'border-2 border-window')} style={{ width: size, height: size }} />
}

/** A Bot is waiting on you. A dot, so the preview keeps its room. */
export function NeedsYouDot({ size = 12 }: { size?: number }) {
  return <span role="img" aria-label="Needs you" className="inline-block shrink-0 rounded-full border-2 border-window bg-needs-you-ink" style={{ width: size, height: size }} />
}

/** A Bot is at work, the badge's form of `StatusDot`. */
export function WorkingDot({ size = 12 }: { size?: number }) {
  return (
    <span role="img" aria-label="Working" className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <span className="working-pulse bg-online" />
      <span className="absolute inset-0 rounded-full border-2 border-window bg-online" />
    </span>
  )
}

/**
 * The badge on an avatar that stands alone, in the rail: an amber dot when the Bot needs you, the
 * unread count, a green dot while it works, or a plain dot when the chat was marked unread
 * (`unreadMarks`). The count sends out the working ring meanwhile. `large` on a pinned tile whose
 * name can't share its line with the count, so it shows on a white picture.
 */
export function AvatarBadge({ contact, large = false }: { contact: Contact; large?: boolean }) {
  switch (unreadMarks(contact, false).rim) {
    case 'needsYou':
      return <NeedsYouDot />
    case 'count':
      return (
        <span className="relative inline-flex">
          {contact.activity === 'working' && <span className="working-pulse bg-online" />}
          <span
            className={cn(
              'relative inline-flex items-center justify-center rounded-full border-window bg-primary px-1 text-[10.5px] leading-none font-semibold text-primary-foreground tabular-nums',
              large ? 'h-5 min-w-5 border-[3px]' : 'h-[18px] min-w-[18px] border-2'
            )}
          >
            {contact.unreadCount}
          </span>
        </span>
      )
    case 'working':
      return <WorkingDot />
    case 'markedUnread':
      return <UnreadDot ringed />
    default:
      return null
  }
}

/** A dot for "needs you", or else the unread count, or a plain dot for a chat marked unread: on a row, and on a folded section for the rows it hides. */
export function ContactIndicator({ needsYou, unreadCount, isMarkedUnread = false, small = false }: { needsYou: boolean; unreadCount: number; isMarkedUnread?: boolean; small?: boolean }) {
  if (needsYou) return <NeedsYouDot />
  if (unreadCount > 0) {
    return (
      <span
        aria-label={`${unreadCount} unread`}
        className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-primary leading-none font-semibold text-primary-foreground tabular-nums', small ? 'h-4 min-w-4 px-[5px] text-[10px]' : 'h-5 min-w-5 px-1.5 text-[11.5px]')}
      >
        {unreadCount}
      </span>
    )
  }
  if (isMarkedUnread) return <UnreadDot size={small ? 9.6 : 12} />
  return null
}
