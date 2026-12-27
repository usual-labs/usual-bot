/**
 * Port of UsualUI/Contacts/PinnedTiles.swift (with `TileRows`).
 *
 * The pinned chats at the top of the sidebar, as in Grok: a large avatar over the name for each, in
 * centred rows, in the order you put them. A tile shows no preview: the unread count is beside its
 * name (`unreadMarks.ts`), and its rim says whether the Bot needs you or is at work. A tile dragged onto another takes its place (`dropRules.ts`).
 */
import { useDraggable, useDroppable } from '@dnd-kit/core'
import { useLayoutEffect, useRef, useState } from 'react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { AvatarBadge, ContactIndicator, NeedsYouDot, WorkingDot } from '@/components/avatar/Badges'
import type { MenuEntry } from '@/components/menu'
import { ChatContextMenu, ShortcutHint } from '@/features/sidebar/ChatMenu'
import { pressHandlers } from '@/features/sidebar/ContactRow'
import { rowSpeech } from '@/features/sidebar/speech'
import type { Contact } from '@/model/contact'
import { unreadMarks } from '@/model/sidebar/unreadMarks'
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
  const line = useNameLine(contact, size.name, layout, width)
  const { rim, besideName, nameIsBold } = unreadMarks(contact, line.countFits)
  return (
    <div ref={drop.setNodeRef} style={{ width }} className="shrink-0">
      <ChatContextMenu entries={menu}>
        <button
          ref={drag.setNodeRef}
          type="button"
          data-contact-id={contact.id}
          aria-current={selected ? 'page' : undefined}
          aria-label={rowSpeech(contact, '', null)}
          title={line.isCut ? contact.name : undefined}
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
                {line.countFits ? <StatusRim rim={rim} /> : <AvatarBadge contact={contact} large />}
              </span>
            )}
          </span>
          {/* The name's height: the taller count overhangs it, so one coming or going moves only the name, sideways. */}
          <span ref={line.ref} className="relative flex w-full items-center justify-center gap-1.5 text-ink" style={{ fontSize: size.name }}>
            <span className={cn('min-w-0 truncate', nameIsBold && line.boldFits && 'font-semibold')}>{contact.name}</span>
            {besideName && (
              <span className="-my-1 inline-flex shrink-0">
                <ContactIndicator needsYou={false} unreadCount={contact.unreadCount} isMarkedUnread small={layout === 'mac'} />
              </span>
            )}
          </span>
          {number !== null && <ShortcutHint number={number} label={numberKey} className="absolute top-1 right-1.5" />}
        </button>
      </ChatContextMenu>
    </div>
  )
}

/** Needs you or working, larger, centred where the count was. */
function StatusRim({ rim }: { rim: ReturnType<typeof unreadMarks>['rim'] }) {
  if (rim !== 'needsYou' && rim !== 'working') return null
  return <span className="flex size-[18px] items-center justify-center">{rim === 'needsYou' ? <NeedsYouDot size={16} /> : <WorkingDot size={16} />}</span>
}

const nameGap = 6

/**
 * Whether the count goes beside the name: always on the phone, where a long name gives way to it. On
 * a wide layout only when the whole name fits with it, or it stays on the rim. The name is bold while
 * unread only if it's whole that way too: a message arriving never costs it letters.
 */
function useNameLine(contact: Contact, fontSize: number, layout: 'mac' | 'phone', width: number) {
  const ref = useRef<HTMLSpanElement>(null)
  const [line, setLine] = useState({ countFits: layout === 'phone', boldFits: false, isCut: false })
  const { name, unreadCount, isMarkedUnread } = contact
  useLayoutEffect(() => {
    const room = ref.current?.clientWidth ?? 0
    if (room === 0) return
    const family = getComputedStyle(ref.current!).fontFamily
    const [regular, bold] = [textWidth(name, `400 ${fontSize}px ${family}`), textWidth(name, `600 ${fontSize}px ${family}`)]
    // `ContactIndicator`'s: a capsule at least as wide as it's tall, its number between the padding, or the dot.
    const [capsule, padding, number, dot] = layout === 'mac' ? [16, 5, 10, 9.6] : [20, 6, 11.5, 12]
    const mark = unreadCount > 0 ? Math.max(capsule, textWidth(String(unreadCount), `600 ${number}px ${family}`) + 2 * padding) : isMarkedUnread ? dot : 0
    const taken = mark > 0 ? nameGap + mark : 0
    const countFits = layout === 'phone' || regular + taken <= room + 0.5
    const forName = room - (countFits ? taken : 0)
    setLine({ countFits, boldFits: bold <= forName, isCut: regular > forName })
  }, [name, unreadCount, isMarkedUnread, fontSize, layout, width])
  return { ref, ...line }
}

let measuring: CanvasRenderingContext2D | null | undefined

function textWidth(text: string, font: string): number {
  measuring ??= document.createElement('canvas').getContext('2d')
  if (!measuring) return Infinity
  measuring.font = font
  return measuring.measureText(text).width
}
