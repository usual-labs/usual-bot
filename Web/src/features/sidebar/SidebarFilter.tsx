/**
 * Port of UsualUI/Contacts/SidebarUnread.swift, ContactList+Unread.swift and the iPhone's
 * `unreadMenu` in RootView.swift: the sidebar's Filter menu (Unread Only, Mark All as Read, and
 * Pause Every Bot or Resume All), the bar above the list while it shows unread chats only, what it
 * says when there are none, and the pill floating over the list while unread chats are scrolled
 * out of sight.
 */
import { ArrowDown, ArrowUp, CircleCheck, ListFilter, Mail, MailOpen } from 'lucide-react'
import { useState } from 'react'
import { DropdownMenuEntries, type MenuEntry, separator } from '@/components/menu'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { pauseAllEntries } from '@/features/pause/Pausing'
import { hasUnread } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { markAllRead, type UnreadJump, unreadJumpSpeech, unreadOnly, useUnreadOnly } from '@/model/sidebar/unread'
import { cn } from '@/lib/utils'

/** What the Filter menu holds. Mark All as Read while anything is unread, snoozed chats too. */
export function filterEntries(gateway: GatewayModel): MenuEntry[] {
  const anything = gateway.sidebarContacts.some(hasUnread)
  return [
    { kind: 'item', label: 'Unread Only', icon: Mail, checked: unreadOnly.on, onSelect: () => unreadOnly.toggle() },
    { kind: 'item', label: 'Mark All as Read', icon: MailOpen, disabled: !anything, onSelect: () => markAllRead(gateway) },
    separator,
    ...pauseAllEntries(gateway)
  ]
}

/** The Filter button: in the wide sidebar's top pill and beside New on a phone. Filled while the filter is on. */
export function FilterButton({ gateway, look = 'plain', size = 32 }: { gateway: GatewayModel; look?: 'plain' | 'round'; size?: number }) {
  const filter = useUnreadOnly()
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Filter"
              aria-description={filter.on ? 'Unread only' : 'All chats'}
              className={cn(
                'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                look === 'round' ? 'bg-floating shadow-float hover:bg-selection' : 'hover:bg-selection hover:text-ink',
                filter.on ? 'text-ink' : look === 'round' ? 'text-ink' : 'text-secondary-ink'
              )}
              style={{ width: size, height: size }}
            >
              <ListFilter className={cn('size-[18px]', filter.on && 'rounded-full bg-ink p-[3px] text-window')} strokeWidth={filter.on ? 2.25 : 1.75} aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">{filter.on ? 'Filter: unread only' : 'Filter'}</TooltipContent>
      </Tooltip>
      {open && (
        <DropdownMenuContent align="end" className="min-w-52 bg-floating shadow-float">
          <DropdownMenuEntries entries={filterEntries(gateway)} />
        </DropdownMenuContent>
      )}
    </DropdownMenu>
  )
}

/** Above the list while it shows unread chats only, with the way back to all of them. */
export function UnreadFilterBar({ phone }: { phone: boolean }) {
  return (
    <div className={cn('flex min-h-[30px] items-center gap-2', phone ? 'px-4 py-1 text-[15px]' : 'px-2.5 text-[12px]')}>
      <span className="flex flex-1 items-center gap-1.5 text-secondary-ink">
        <ListFilter className="size-3.5" aria-hidden="true" />
        Unread only
      </span>
      <button type="button" onClick={() => unreadOnly.set(false)} className="cursor-pointer rounded-md px-1 font-medium text-ink outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50">
        Show All
      </button>
    </div>
  )
}

/** The Unread filter left nothing. */
export function NoUnreadChats({ phone }: { phone: boolean }) {
  return (
    <div role="status" className={cn('flex flex-col items-center gap-2 px-5 py-10 text-center', phone ? 'text-[15px]' : 'text-[13px]')}>
      <CircleCheck className="size-7 text-secondary-ink" aria-hidden="true" />
      <p className="font-medium text-ink">No Unread Chats</p>
      <p className="text-secondary-ink">You’ve read everything.</p>
      <Button size="sm" variant="secondary" onClick={() => unreadOnly.set(false)}>
        Show All Chats
      </Button>
    </div>
  )
}

/** "2 unread", floating over the list while unread chats are out of sight. The rail has room for the arrow and the number only. */
export function UnreadPill({ jump, compact, onClick }: { jump: UnreadJump; compact: boolean; onClick: () => void }) {
  const Arrow = jump.isBelow ? ArrowDown : ArrowUp
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={unreadJumpSpeech(jump)}
      aria-description="Scrolls to it"
      className="pointer-events-auto inline-flex h-[26px] cursor-pointer items-center gap-1 rounded-full bg-new-line px-2.5 text-[12px] font-medium text-on-color shadow-[0_2px_6px_rgb(0_0_0/0.15)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <Arrow className="size-3" strokeWidth={2.5} aria-hidden="true" />
      {compact ? jump.count : `${jump.count} unread`}
    </button>
  )
}
