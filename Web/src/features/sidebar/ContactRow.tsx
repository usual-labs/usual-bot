/**
 * Port of UsualUI/Contacts/ContactRow.swift.
 *
 * One sidebar row: avatar, name, preview and an unread count, with a dot on the avatar while the Bot
 * works or needs you. As in Grok, the phone's list says when each chat was last active and the
 * Mac's sidebar doesn't. In the narrow window's rail it's the avatar alone with the count as a
 * badge. A pinned chat is a row only in a search and the rail (`PinnedTiles` otherwise), and a
 * search marks it with a pin. A Bot with a short role (`contactRole`) shows it after its name, and
 * a chat whose notifications are muted or turned down shows a bell with a line through it.
 */
import { useDraggable, useDroppable } from '@dnd-kit/core'
import { Pin } from 'lucide-react'
import type { PointerEvent } from 'react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { AvatarBadge, ContactIndicator } from '@/components/avatar/Badges'
import type { MenuEntry } from '@/components/menu'
import { MutedMark } from '@/features/notifications/ChatAlertsControls'
import { ChatContextMenu, MoreButton, ShortcutHint } from '@/features/sidebar/ChatMenu'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { previewText, rowSpeech, stamp } from '@/features/sidebar/speech'
import { SwipeRow, type Swipes } from '@/features/sidebar/SwipeRow'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { alertsOf } from '@/model/notifications/alertRules'
import { alertsSummary } from '@/model/notifications/chatAlerts'
import { useModel } from '@/model/observable'
import { contactRole } from '@/model/sidebar/botRole'
import { cn } from '@/lib/utils'

export type RowLayout = 'mac' | 'phone' | 'rail'

export interface RowProps {
  contact: Contact
  /** A room's Bots, for its picture; empty for a Bot. */
  members: Contact[]
  layout: RowLayout
  selected: boolean
  /** The number ⌥ opens it with, while ⌥ is held. */
  number: number | null
  /** The key the number goes with: ⌥ or Alt+. */
  numberKey: string
  menu: () => MenuEntry[]
  onOpen: () => void
  /** Dragged to pin it or file it in a section (wide layouts, outside a search). */
  draggable: boolean
  /** A pinned chat in the rail: another dropped on it takes its place. */
  pinTarget?: boolean
  highlighted?: boolean
  /** The gateway the chat is on, for its notification rules. */
  gateway?: GatewayModel | null
  /** A phone row's swipe actions. */
  swipes?: Swipes | null
}

/** Opens on press with a mouse, as the Mac's rows do (`OpensOnPress`), and on click otherwise. */
export function pressHandlers(open: () => void) {
  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button === 0 && !event.ctrlKey && !event.metaKey) open()
    },
    onClick: (event: { detail: number; nativeEvent: Event }) => {
      const pointer = (event.nativeEvent as globalThis.PointerEvent).pointerType
      if (pointer !== 'mouse' || event.detail === 0) open()
    }
  }
}

export function ContactRow(props: RowProps) {
  const { contact, members, layout, selected, number, numberKey, menu, onOpen, draggable, pinTarget = false, highlighted = false, gateway = null, swipes = null } = props
  const drag = useDraggable({ id: contact.id, disabled: !draggable })
  const drop = useDroppable({ id: `pin:${contact.id}`, disabled: !pinTarget })
  const phone = layout === 'phone'
  const { advancedView } = useChatPreferences()
  const preview = previewText(contact, advancedView)
  const when = phone && contact.lastActive !== undefined ? stamp(contact.lastActive) : null
  const press = pressHandlers(onOpen)
  const alerts = useChatAlertsWords(gateway, contact)
  const role = contactRole(contact)

  if (layout === 'rail') {
    return (
      <div ref={drop.setNodeRef} className="flex justify-center">
        <ChatContextMenu entries={menu}>
          <button
            ref={drag.setNodeRef}
            type="button"
            data-contact-id={contact.id}
            aria-current={selected ? 'page' : undefined}
            aria-label={rowSpeech(contact, '', null)}
            title={contact.name}
            {...drag.listeners}
            onPointerDown={(event) => {
              drag.listeners?.onPointerDown?.(event)
              press.onPointerDown(event)
            }}
            onClick={press.onClick}
            className={cn(
              'relative cursor-pointer rounded-[12px] px-1.5 py-2 outline-none hover:bg-selection/60 focus-visible:ring-[3px] focus-visible:ring-ring/50',
              (selected || highlighted || drop.isOver) && 'bg-selection',
              drag.isDragging && 'opacity-40'
            )}
          >
            <ContactAvatar contact={contact} members={members} size={44} showsStatus={false} />
            <span className="absolute right-0 bottom-1.5">
              {number !== null ? <ShortcutHint number={number} label={numberKey} className="translate-x-1" /> : <AvatarBadge contact={contact} />}
            </span>
          </button>
        </ChatContextMenu>
      </div>
    )
  }

  const row = (
    <div className="group relative">
      <ChatContextMenu entries={menu}>
        <button
          ref={drag.setNodeRef}
          type="button"
          data-contact-id={contact.id}
          aria-current={selected ? 'page' : undefined}
          aria-label={rowSpeech(contact, preview, when, alerts)}
          {...drag.listeners}
          onPointerDown={(event) => {
            drag.listeners?.onPointerDown?.(event)
            press.onPointerDown(event)
          }}
          onClick={press.onClick}
          className={cn(
            'flex w-full cursor-pointer items-center text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
            phone
              ? 'relative gap-4 py-3 pr-4 pl-4 after:absolute after:right-0 after:bottom-0 after:left-[80px] after:h-px after:bg-border active:bg-selection'
               : 'gap-3 rounded-[12px] px-2.5 py-2 hover:bg-selection/60',
            !phone && (selected || highlighted) && 'bg-selection hover:bg-selection',
            drag.isDragging && 'opacity-40'
          )}
        >
          <ContactAvatar contact={contact} members={members} size={phone ? 48 : 36} />
          <span className={cn('flex min-w-0 flex-1 flex-col', phone ? 'gap-1' : 'gap-0.5')}>
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="flex min-w-0 items-baseline gap-[5px]">
                <span className={cn('truncate text-ink', phone ? 'text-[17px]' : 'text-[14px] font-medium')}>{contact.name}</span>
                {contact.isPinned && <Pin className="size-[10px] shrink-0 fill-current text-secondary-ink/75" aria-hidden="true" />}
                {gateway && <MutedMark gateway={gateway} contact={contact} className={cn('shrink-0 self-center text-secondary-ink/75', phone ? 'size-3' : 'size-[10px]')} />}
                {/* Quiet, so the name still leads; it gives way before the name is cut short. */}
                {role && (
                  <span aria-hidden="true" className={cn('min-w-0 shrink-[100] truncate rounded-full border border-border px-1.5 text-secondary-ink', phone ? 'text-[13.5px]' : 'text-[11px]')}>
                    {role}
                  </span>
                )}
              </span>
              {when && <span className="ml-auto shrink-0 text-[14px] text-secondary-ink/75">{when}</span>}
            </span>
            {/* The text's own height: the taller badge overhangs it rather than moving the row when a count appears. */}
            <span className={cn('flex min-w-0 items-center gap-2', phone ? 'h-[19px]' : 'h-4')}>
              <span className={cn('min-w-0 flex-1 truncate text-secondary-ink', phone ? 'text-[15.5px]' : 'text-[13px]')}>{preview}</span>
              <ContactIndicator needsYou={false} unreadCount={contact.unreadCount} isMarkedUnread={contact.isMarkedUnread} />
            </span>
          </span>
          {number !== null && <ShortcutHint number={number} label={numberKey} />}
        </button>
      </ChatContextMenu>
      {!phone && <MoreButton label={`More for ${contact.name}`} entries={menu} className="absolute top-1.5 right-1.5 bg-window" />}
    </div>
  )
  return phone && swipes ? <SwipeRow swipes={swipes}>{row}</SwipeRow> : row
}

/** "Muted for 42 more minutes", or what its level lets through, for a screen reader after the row. */
function useChatAlertsWords(gateway: GatewayModel | null, contact: Contact): string | null {
  const rules = useModel(gateway ? alertsOf(gateway) : null)
  if (!rules?.isQuiet(contact.id)) return null
  return alertsSummary(rules.alerts(contact.id))
}
