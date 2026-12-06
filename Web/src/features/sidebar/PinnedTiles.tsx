/**
 * Port of UsualUI/Contacts/PinnedTiles.swift (with `TileRows`).
 *
 * The pinned chats at the top of the sidebar, as in Grok: a large avatar over the name for each, in
 * centred rows, in the order you put them. A tile shows no preview, so its badge says what's
 * waiting. A tile dragged onto another takes its place (`dropRules.ts`).
 */
import { useDraggable, useDroppable } from '@dnd-kit/core'
import { useLayoutEffect, useRef, useState } from 'react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { AvatarBadge } from '@/components/avatar/Badges'
import type { MenuEntry } from '@/components/menu'
import { ChatContextMenu, ShortcutHint } from '@/features/sidebar/ChatMenu'
import { pressHandlers } from '@/features/sidebar/ContactRow'
import { rowSpeech } from '@/features/sidebar/speech'
import type { Contact } from '@/model/contact'
import { cn } from '@/lib/utils'

/** Grok's sizes: the phone's tiles are much the larger. */
const sizes = {
  mac: { avatar: 56, name: 12, gap: 6, minWidth: 76, maxWidth: 94, spacing: 4 },
  phone: { avatar: 88, name: 16, gap: 8, minWidth: 104, maxWidth: 140, spacing: 8 }
} as const

/** How many tiles a row of `width` takes, out of `count`, and how wide each is (`TileRows.fit`). */
export function fitTiles(count: number, width: number, minWidth: number, maxWidth: number, spacing: number): { perRow: number; tileWidth: number } {
  const fits = Math.floor((width + spacing) / (minWidth + spacing))
  const perRow = Math.max(1, Math.min(count, fits))
  const shared = (width - (perRow - 1) * spacing) / perRow
  return { perRow, tileWidth: Math.max(0, Math.min(maxWidth, shared)) }
}

export function PinnedTiles({
  contacts,
  membersOf,
  layout,
  selected,
  numbers,
  numberKey,
  menu,
  onOpen,
  draggable,
  dropTarget
}: {
  contacts: Contact[]
  membersOf: (contact: Contact) => Contact[]
  layout: 'mac' | 'phone'
  selected: string | null
  numbers: Map<string, number>
  numberKey: string
  menu: (contact: Contact) => () => MenuEntry[]
  onOpen: (contact: Contact) => void
  draggable: boolean
  /** The tile a chat is being dragged over. */
  dropTarget: string | null
}) {
  const size = sizes[layout]
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(element)
    setWidth(element.getBoundingClientRect().width)
    return () => observer.disconnect()
  }, [])
  const { perRow, tileWidth } = fitTiles(contacts.length, width || size.maxWidth * contacts.length, size.minWidth, size.maxWidth, size.spacing)
  const rows: Contact[][] = []
  for (let index = 0; index < contacts.length; index += perRow) rows.push(contacts.slice(index, index + perRow))

  return (
    <div ref={ref} role="group" aria-label="Pinned" className="flex flex-col" style={{ gap: size.spacing }}>
      {rows.map((row, index) => (
        <div key={index} className="flex justify-center" style={{ gap: size.spacing }}>
          {row.map((contact) => (
            <Tile
              key={contact.id}
              contact={contact}
              members={membersOf(contact)}
              layout={layout}
              width={tileWidth}
              selected={contact.id === selected || contact.id === dropTarget}
              number={numbers.get(contact.id) ?? null}
              numberKey={numberKey}
              menu={menu(contact)}
              onOpen={() => onOpen(contact)}
              draggable={draggable}
            />
          ))}
        </div>
      ))}
    </div>
  )
}

function Tile({
  contact,
  members,
  layout,
  width,
  selected,
  number,
  numberKey,
  menu,
  onOpen,
  draggable
}: {
  contact: Contact
  members: Contact[]
  layout: 'mac' | 'phone'
  width: number
  selected: boolean
  number: number | null
  numberKey: string
  menu: () => MenuEntry[]
  onOpen: () => void
  draggable: boolean
}) {
  const size = sizes[layout]
  const drag = useDraggable({ id: contact.id, disabled: !draggable })
  const drop = useDroppable({ id: `pin:${contact.id}`, disabled: !draggable })
  const press = pressHandlers(onOpen)
  // On the circle's edge, which is this far in from the avatar's corner.
  const inward = size.avatar * 0.146 - 9
  return (
    <div ref={drop.setNodeRef} style={{ width }} className="shrink-0">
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
            'relative flex w-full cursor-pointer flex-col items-center rounded-[12px] px-1 py-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
            // The phone opens the chat over the list, so nothing there stays selected.
            layout === 'mac' && 'hover:bg-selection/60',
            layout === 'mac' && (selected || drop.isOver) && 'bg-selection hover:bg-selection',
            layout === 'phone' && 'active:bg-selection',
            drag.isDragging && 'opacity-40'
          )}
          style={{ gap: size.gap }}
        >
          <span className="relative">
            <ContactAvatar contact={contact} members={members} size={size.avatar} showsStatus={false} />
            {number === null && (
              <span className="absolute" style={{ right: inward, bottom: inward }}>
                <AvatarBadge contact={contact} />
              </span>
            )}
          </span>
          <span className="w-full truncate text-center text-ink" style={{ fontSize: size.name }}>
            {contact.name}
          </span>
          {number !== null && <ShortcutHint number={number} label={numberKey} className="absolute top-1 right-1.5" />}
        </button>
      </ChatContextMenu>
    </div>
  )
}
