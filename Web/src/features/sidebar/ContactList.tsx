/**
 * Port of UsualUI/Contacts/ContactList.swift (and SidebarDrag.swift's drop layer, with dnd-kit).
 *
 * The sidebar: the pinned chats as tiles in the order you put them, then every other Bot and room by
 * its newest message, grouped into sections once there are any. A search lists its matches
 * together, and the rail groups without tiles or headings. ↑ and ↓ move between chats.
 */
import { type CollisionDetection, DndContext, type DragEndEvent, type DragOverEvent, DragOverlay, PointerSensor, pointerWithin, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useState } from 'react'
import { toast } from 'sonner'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import type { MenuEntry } from '@/components/menu'
import { separator } from '@/components/menu'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { contactMatches } from '@/features/sidebar/chatOrder'
import { ContactRow, type RowLayout } from '@/features/sidebar/ContactRow'
import { drop, dropTarget, type DropTarget, type Over, sameTarget } from '@/features/sidebar/dropRules'
import { PinnedTiles } from '@/features/sidebar/PinnedTiles'
import { rowMenuEntries } from '@/features/sidebar/rowMenu'
import { SectionHeader, SectionNameField } from '@/features/sidebar/SectionHeader'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type ContactSection, type SidebarBlock, unassignedBlockId } from '@/model/sidebar/blocks'
import { cn } from '@/lib/utils'

export interface ContactListProps {
  gateway: GatewayModel
  layout: RowLayout
  /** Shows only chats whose name or last message has it, in one list without headings. */
  query: string
  /** The chat on screen. */
  selected: string | null
  onOpen: (contactId: string) => void
  /** The chat's Bot left the sidebar (hidden): close it if it's open. */
  onRemoved: (contactId: string) => void
  /** ⌥1–9's numbers, while ⌥ is held. */
  numbers: Map<string, number>
  numberKey: string
}

// A dragged chat over a pinned chat takes its place; anywhere else it goes to the block under it.
const collisions: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  const pin = hits.find((hit) => String(hit.id).startsWith('pin:'))
  return pin ? [pin] : hits.filter((hit) => String(hit.id).startsWith('block:')).slice(0, 1)
}

function overOf(id: string | number | undefined): Over | null {
  const text = String(id ?? '')
  if (text.startsWith('pin:')) return { kind: 'pin', id: text.slice(4) }
  if (text.startsWith('block:')) return { kind: 'block', id: text.slice(6) }
  return null
}

export function ContactList({ gateway, layout, query, selected, onOpen, onRemoved, numbers, numberKey }: ContactListProps) {
  const [renaming, setRenaming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<ContactSection | null>(null)
  const [target, setTarget] = useState<DropTarget | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))

  const sections = gateway.sections
  const contacts = gateway.sidebarContacts
  const byId = new Map([...gateway.hiddenBots, ...contacts].map((contact) => [contact.id, contact]))
  const membersOf = (contact: Contact) => contact.memberIds.flatMap((id) => byId.get(id) ?? [])
  const searching = query.trim() !== ''
  const isGrouped = sections.sections.length > 0 && !searching
  const showsHeadings = isGrouped && layout !== 'rail'
  const draggable = layout !== 'phone' && !searching

  const blocks: SidebarBlock[] = searching
    ? [
        {
          id: unassignedBlockId,
          section: null,
          contacts: sections.ordered(contacts.filter((contact) => contactMatches(contact, query))),
          isPinned: false,
          needsYou: false,
          unreadCount: 0,
          hasMarkedUnread: false
        }
      ]
    : gateway.blocks
  // Without headings an empty block shows nothing.
  const visible = blocks.filter((block) => showsHeadings || block.contacts.length > 0)
  // The rail has no heading to open a folded section with, so it folds nothing.
  const isFolded = (block: SidebarBlock) => showsHeadings && sections.isFolded(block.id)
  const shown = visible.flatMap((block) => (isFolded(block) ? [] : block.contacts))
  const pinnedIds = visible.find((block) => block.isPinned)?.contacts.map((contact) => contact.id) ?? []

  const newSection = (contact: Contact) => {
    const section = sections.create(contact)
    // Search and the rail show no heading to type the name into.
    if (layout !== 'rail' && !searching) setRenaming(section.id)
  }

  const menuFor = (contact: Contact, pinned: string[]) => (): MenuEntry[] =>
    rowMenuEntries({ gateway, contact, pinned, newSection, failed: (problem) => toast.error('Couldn’t change that chat', { description: problem }), removed: (gone) => onRemoved(gone.id) })

  const sectionMenu = (section: ContactSection) => (): MenuEntry[] => {
    const list = sections.sections
    return [
      { kind: 'item', label: 'Rename', icon: Pencil, onSelect: () => setRenaming(section.id) },
      { kind: 'item', label: 'Move Up', icon: ArrowUp, disabled: list[0]?.id === section.id, onSelect: () => sections.shift(section, -1) },
      { kind: 'item', label: 'Move Down', icon: ArrowDown, disabled: list[list.length - 1]?.id === section.id, onSelect: () => sections.shift(section, 1) },
      separator,
      {
        kind: 'item',
        label: 'Delete',
        icon: Trash2,
        destructive: true,
        onSelect: () => {
          // A pinned chat is filed under it too, though it isn't listed there.
          if (gateway.sidebarContacts.some((contact) => contact.sectionId === section.id)) setDeleting(section)
          else sections.delete(section, gateway.sidebarContacts)
        }
      }
    ]
  }

  const row = (contact: Contact, pinTarget = false) => (
    <ContactRow
      key={contact.id}
      contact={contact}
      members={membersOf(contact)}
      layout={layout}
      selected={contact.id === selected}
      highlighted={target?.kind === 'pin' && target.id === contact.id}
      number={numbers.get(contact.id) ?? null}
      numberKey={numberKey}
      menu={menuFor(contact, [])}
      onOpen={() => onOpen(contact.id)}
      draggable={draggable}
      pinTarget={pinTarget && draggable}
    />
  )

  const heading = (block: SidebarBlock) => {
    const section = block.section
    if (section && renaming === section.id) {
      return (
        <SectionNameField
          key={`rename-${section.id}`}
          name={section.name}
          phone={layout === 'phone'}
          commit={(name) => {
            setRenaming((current) => (current === section.id ? null : current))
            sections.rename(section, name, gateway.sidebarContacts)
          }}
          cancel={() => setRenaming(null)}
        />
      )
    }
    return (
      <SectionHeader
        title={section?.name ?? 'Other'}
        block={block}
        isFolded={isFolded(block)}
        phone={layout === 'phone'}
        toggle={() => sections.toggleFolded(block.id)}
        menu={section ? sectionMenu(section) : null}
      />
    )
  }

  const moveSelection = (event: KeyboardEvent) => {
    if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
    const from = (event.target as HTMLElement).closest('[data-contact-id]')?.getAttribute('data-contact-id')
    if (!from || !shown.length) return
    event.preventDefault()
    const index = shown.findIndex((contact) => contact.id === from)
    const next = shown[Math.min(Math.max((index < 0 ? -1 : index) + (event.key === 'ArrowDown' ? 1 : -1), 0), shown.length - 1)]
    onOpen(next.id)
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-contact-id="${CSS.escape(next.id)}"]`)?.focus())
  }

  const onDragOver = (event: DragOverEvent) => {
    const contact = contacts.find((item) => item.id === String(event.active.id))
    const next = contact ? dropTarget(contact, overOf(event.over?.id), visible, isGrouped) : null
    if (!sameTarget(next, target)) setTarget(next)
  }

  const onDragEnd = (event: DragEndEvent) => {
    const contact = contacts.find((item) => item.id === String(event.active.id))
    const landing = contact ? dropTarget(contact, overOf(event.over?.id), visible, isGrouped) : null
    setTarget(null)
    setDragging(null)
    if (contact && landing) drop(sections, contact, landing, visible, isGrouped)
  }

  const dragged = dragging ? contacts.find((contact) => contact.id === dragging) : null

  if (searching && !blocks[0].contacts.length) {
    return <p className={cn('px-4 py-6 text-center text-[13px] text-secondary-ink', layout === 'phone' && 'text-[15px]')}>No chats match “{query.trim()}”</p>
  }

  const list = (
    <div onKeyDown={moveSelection} className={cn('flex flex-col', layout === 'phone' ? 'pb-2' : layout === 'rail' ? 'gap-1 px-1.5 py-1.5' : 'gap-1 px-2.5 py-1.5')}>
      {visible.map((block, index) => (
        <Block
          key={block.id}
          id={block.id}
          enabled={draggable}
          spaced={layout !== 'phone'}
          highlighted={target?.kind === 'block' && target.id === block.id}
          className={cn(showsHeadings && index > 0 && layout !== 'phone' && 'mt-2')}
        >
          {block.isPinned && layout !== 'rail' ? (
            <div className={layout === 'phone' ? 'px-4 pt-2 pb-4' : 'pb-1.5'}>
              <PinnedTiles
                contacts={block.contacts}
                membersOf={membersOf}
                layout={layout === 'phone' ? 'phone' : 'mac'}
                selected={selected}
                numbers={numbers}
                numberKey={numberKey}
                menu={(contact) => menuFor(contact, pinnedIds)}
                onOpen={(contact) => onOpen(contact.id)}
                draggable={draggable}
                dropTarget={target?.kind === 'pin' ? target.id : null}
              />
            </div>
          ) : (
            <>
              {showsHeadings && !block.isPinned && heading(block)}
              {layout === 'rail' && index > 0 && <hr className="mx-2 my-1 border-border" />}
              {!isFolded(block) &&
                (showsHeadings && !block.contacts.length ? (
                  <p className={cn('text-secondary-ink', layout === 'phone' ? 'px-4 py-2 text-[15px]' : 'px-2.5 py-2 text-[13px]')}>
                    {layout === 'phone' ? 'Touch and hold a chat to move it here' : 'Drag chats here'}
                  </p>
                ) : (
                  block.contacts.map((contact) => row(contact, block.isPinned))
                ))}
            </>
          )}
        </Block>
      ))}
    </div>
  )

  return (
    <>
      {draggable ? (
        <DndContext
          sensors={sensors}
          collisionDetection={collisions}
          onDragStart={(event) => setDragging(String(event.active.id))}
          onDragOver={onDragOver}
          onDragEnd={onDragEnd}
          onDragCancel={() => {
            setTarget(null)
            setDragging(null)
          }}
        >
          {list}
          <DragOverlay dropAnimation={null}>{dragged ? <ContactAvatar contact={dragged} members={membersOf(dragged)} size={32} showsStatus={false} /> : null}</DragOverlay>
        </DndContext>
      ) : (
        list
      )}
      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent className="bg-floating shadow-float">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>Its chats move to Other.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-on-color hover:bg-destructive/90"
              onClick={() => {
                if (deleting) sections.delete(deleting, gateway.sidebarContacts)
                setDeleting(null)
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

/** A heading and its rows, which together are where a dragged chat lands. */
function Block({
  id,
  enabled,
  spaced,
  highlighted,
  className,
  children
}: {
  id: string
  enabled: boolean
  spaced: boolean
  highlighted: boolean
  className?: string
  children: ReactNode
}) {
  const { setNodeRef } = useDroppable({ id: `block:${id}`, disabled: !enabled })
  return (
    <div ref={setNodeRef} className={cn('flex flex-col rounded-[12px]', spaced && 'gap-1', highlighted && 'bg-selection', className)}>
      {children}
    </div>
  )
}
