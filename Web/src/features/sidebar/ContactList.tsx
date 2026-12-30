/**
 * The sidebar: "Waiting on you" while anything is, the pinned chats as tiles in the order you put
 * them, then every other Bot and room by its newest message, grouped into sections once there are
 * any, and last the snoozed chats, folded. A search lists its matches together, snoozed ones too,
 * and the rail groups without tiles or headings and leaves snoozed chats out. The Unread filter
 * keeps chats with something unread or waiting on you, and a pill floats over the list while
 * unread chats are scrolled out of sight. ↑ and ↓ move between chats.
 */
import { type CollisionDetection, DndContext, type DragEndEvent, type DragOverEvent, DragOverlay, PointerSensor, pointerWithin, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { describeError } from '@/gateway/errors'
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
import { contactMatches, neighbour } from '@/features/sidebar/chatOrder'
import { ContactRow, type RowLayout } from '@/features/sidebar/ContactRow'
import { drop, dropTarget, type DropTarget, type Over, sameTarget, type SectionTarget, sectionTarget } from '@/features/sidebar/dropRules'
import { PinnedTiles } from '@/features/sidebar/PinnedTiles'
import { useRailHover } from '@/features/sidebar/RailHoverCard'
import { rowMenuEntries } from '@/features/sidebar/rowMenu'
import { SectionHeader, SectionNameField } from '@/features/sidebar/SectionHeader'
import { NoUnreadChats, UnreadFilterBar, UnreadPill } from '@/features/sidebar/SidebarFilter'
import { rowSwipes } from '@/features/sidebar/SwipeRow'
import { CrashReportCard } from '@/features/sidebar/CrashReportCard'
import { WaitingEntryRow } from '@/features/sidebar/WaitingOnYou'
import { hideBot } from '@/features/sidebar/botActions'
import { useShell } from '@/features/shell/ShellContext'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type ContactSection, type SidebarBlock, unassignedBlockId } from '@/model/sidebar/blocks'
import { findUnreadJump, openedAgain, unreadFilterShows, useUnreadOnly } from '@/model/sidebar/unread'
import { cn } from '@/lib/utils'

export interface ContactListProps {
  gateway: GatewayModel
  layout: RowLayout
  /** Shows only chats whose name or last message has it, in one list without headings. */
  query: string
  /** The chat on screen. */
  selected: string | null
  onOpen: (contactId: string) => void
  /** The chat left the sidebar (hidden or deleted): if it's open, open `next` (the one below it, or above), or close it with none. */
  onRemoved: (contactId: string, next: string | null) => void
  /** ⌥1–9's numbers, while ⌥ is held. */
  numbers: Map<string, number>
  numberKey: string
}

/** The ID of the section whose heading is dragged, or `null` when it's a chat. */
const sectionIdOf = (dragged: string | number) => (String(dragged).startsWith('section:') ? String(dragged).slice(8) : null)

// A dragged section goes to the nearest gap between sections, however tall they are.
const nearestGap: CollisionDetection = ({ droppableContainers, droppableRects, pointerCoordinates: pointer }) => {
  let nearest: { id: string | number; distance: number } | null = null
  for (const { id } of droppableContainers) {
    const rect = droppableRects.get(id)
    if (!pointer || !rect || !/^(before|after):/.test(String(id)) || pointer.x < rect.left || pointer.x > rect.right) continue
    const distance = Math.abs(rect.top - pointer.y)
    if (!nearest || distance < nearest.distance) nearest = { id, distance }
  }
  return nearest ? [{ id: nearest.id }] : []
}

// A dragged chat over a pinned chat takes its place; anywhere else it goes to the block under it.
const collisions: CollisionDetection = (args) => {
  if (sectionIdOf(args.active.id) !== null) return nearestGap(args)
  const hits = pointerWithin(args)
  const pin = hits.find((hit) => String(hit.id).startsWith('pin:'))
  return pin ? [pin] : hits.filter((hit) => String(hit.id).startsWith('block:')).slice(0, 1)
}

function overOf(id: string | number | undefined): Over | null {
  const [, kind, target] = /^(pin|block|before|after):(.*)$/s.exec(String(id ?? '')) ?? []
  return kind ? { kind: kind as Over['kind'], id: target } : null
}

export function ContactList({ gateway, layout, query, selected, onOpen: open, onRemoved, numbers, numberKey }: ContactListProps) {
  // Picking the chat already open opens it again: one marked unread is read.
  const onOpen = (id: string) => {
    if (id === selected) openedAgain(gateway, id)
    open(id)
  }
  const [renaming, setRenaming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<ContactSection | null>(null)
  const [target, setTarget] = useState<DropTarget | SectionTarget | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [showsSnoozed, setShowsSnoozed] = useState(false)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const filter = useUnreadOnly()
  const shell = useShell()
  // State, not a ref: the list can first appear after the Unread filter showed nothing.
  const [listElement, setListElement] = useState<HTMLDivElement | null>(null)
  const onScreen = useRowsOnScreen(listElement)

  const sections = gateway.sections
  const contacts = gateway.sidebarContacts
  const byId = new Map([...gateway.hiddenBots, ...contacts].map((contact) => [contact.id, contact]))
  const membersOf = (contact: Contact) => contact.memberIds.flatMap((id) => byId.get(id) ?? [])
  const rail = useRailHover(layout === 'rail', (id) => byId.get(id), membersOf)
  const searching = query.trim() !== ''
  const isGrouped = sections.sections.length > 0 && !searching
  const showsHeadings = isGrouped && layout !== 'rail'
  const draggable = layout !== 'phone' && !searching
  // The Unread filter, which a search sets aside.
  const filtering = filter.on && !searching
  const kept = filtering ? contacts.filter((contact) => unreadFilterShows(contact, selected)) : contacts
  // Soonest back first. The rail has no heading to unfold them with.
  const snoozed =
    searching || layout === 'rail'
      ? []
      : kept.filter((contact) => contact.snoozedUntil !== undefined).sort((lhs, rhs) => (lhs.snoozedUntil ?? 0) - (rhs.snoozedUntil ?? 0))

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
    : filtering
      ? sections.blocks(kept)
      : gateway.blocks
  // Without headings an empty block shows nothing, and the Unread filter leaves empty sections out.
  const visible = blocks.filter((block) => (showsHeadings && !filtering) || block.contacts.length > 0)
  const shownSections = visible.flatMap((block) => (block.section ? [block.section.id] : []))
  // The rail has no heading to open a folded section with, so it folds nothing.
  const isFolded = (block: SidebarBlock) => showsHeadings && sections.isFolded(block.id)
  const shown = visible.flatMap((block) => (isFolded(block) ? [] : block.contacts))
  // Made while the chat going is still listed: what opens once it's gone.
  const shownIds = shown.map((contact) => contact.id)
  // Every pinned chat in its order, whether the list shows it or not: the Unread filter can show fewer tiles, and a move among those alone would drop the others to the end.
  const pinnedIds = sections.ordered(contacts.filter((contact) => contact.isPinned)).map((contact) => contact.id)
  // The rows in order for the unread pill: not tiles, and not in folded sections.
  const rows = visible.filter((block) => !(block.isPinned && layout !== 'rail') && !isFolded(block)).flatMap((block) => block.contacts)
  const jump = searching ? null : findUnreadJump(rows, onScreen)
  const scrollTo = (id: string) =>
    listElement?.querySelector<HTMLElement>(`[data-contact-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })

  const newSection = (contact: Contact) => {
    const section = sections.create(contact)
    // Search and the rail show no heading to type the name into.
    if (layout !== 'rail' && !searching) setRenaming(section.id)
  }

  const menuFor = (contact: Contact, pinned: string[]) => (): MenuEntry[] =>
    rowMenuEntries({ gateway, contact, pinned, newSection, failed: (problem) => toast.error('Couldn’t change that chat', { description: problem }), removed: (gone) => onRemoved(gone.id, neighbour(gone.id, shownIds)) })

  /** Hide, for a Bot that can be hidden now: asks nothing, as in the menu. */
  const hideFor = (contact: Contact) =>
    contact.kind === 'agent' && gateway.botEditingUnavailable === null
      ? () => {
          hideBot(gateway, contact).then(
            () => onRemoved(contact.id, neighbour(contact.id, shownIds)),
            (error: unknown) => toast.error('Couldn’t change that chat', { description: describeError(error) })
          )
        }
      : null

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
      // A snoozed chat stays put until it comes back.
      draggable={draggable && contact.snoozedUntil === undefined}
      pinTarget={pinTarget && draggable}
      gateway={gateway}
      swipes={layout === 'phone' ? rowSwipes(gateway, contact, shell, hideFor(contact)) : null}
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
        draggable={draggable && section !== null && shownSections.length > 1}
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

  const onDragOver = ({ active, over }: DragOverEvent) => {
    const sectionId = sectionIdOf(active.id)
    const contact = contacts.find((item) => item.id === String(active.id))
    const next = sectionId !== null ? sectionTarget(sectionId, overOf(over?.id), shownSections) : contact ? dropTarget(contact, overOf(over?.id), visible, isGrouped) : null
    if (!sameTarget(next, target)) setTarget(next)
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setTarget(null)
    setDragging(null)
    const sectionId = sectionIdOf(active.id)
    if (sectionId !== null) {
      const place = sectionTarget(sectionId, overOf(over?.id), shownSections)
      if (place) sections.moveSection(sectionId, place.kind, place.id)
      return
    }
    const contact = contacts.find((item) => item.id === String(active.id))
    const landing = contact ? dropTarget(contact, overOf(over?.id), visible, isGrouped) : null
    if (contact && landing) drop(sections, contact, landing, visible, isGrouped)
  }

  const dragged = dragging ? contacts.find((contact) => contact.id === dragging) : null
  const draggedSection = dragging ? sections.sections.find((section) => section.id === sectionIdOf(dragging)) : null

  if (searching && !blocks[0].contacts.length) {
    return <p className={cn('px-4 py-6 text-center text-[13px] text-secondary-ink', layout === 'phone' && 'text-[15px]')}>Nothing matches “{query.trim()}”</p>
  }

  const waiting = searching ? null : <WaitingEntryRow gateway={gateway} layout={layout} openChat={onOpen} />
  if (filtering && !kept.length) {
    return (
      <>
        {waiting}
        {layout !== 'rail' && <NoUnreadChats phone={layout === 'phone'} />}
      </>
    )
  }

  const snoozedBlock: SidebarBlock = { id: 'snoozed', section: null, contacts: snoozed, isPinned: false, needsYou: false, unreadCount: snoozed.reduce((total, contact) => total + contact.unreadCount, 0), hasMarkedUnread: snoozed.some((contact) => contact.isMarkedUnread === true) }
  const pill = jump && (
    <div className={cn('pointer-events-none sticky z-10 flex justify-center py-2.5', jump.isBelow ? 'bottom-(--list-below,0px)' : 'top-(--list-above,0px)')}>
      <UnreadPill jump={jump} compact={layout === 'rail'} onClick={() => scrollTo(jump.target)} />
    </div>
  )

  const list = (
    <div ref={setListElement} onKeyDown={moveSelection} {...rail.handlers} className={cn('flex flex-col', layout === 'phone' ? 'pb-2' : layout === 'rail' ? 'gap-1 px-1.5 py-1.5' : 'gap-1 px-2.5 py-1.5', /* A section lands between rows, so none lights up under it. */ draggedSection && 'pointer-events-none')}>
      {jump && !jump.isBelow && pill}
      {layout !== 'rail' && <CrashReportCard />}
      {waiting && <div className={layout === 'phone' ? undefined : 'pb-1'}>{waiting}</div>}
      {filtering && layout !== 'rail' && <UnreadFilterBar phone={layout === 'phone'} />}
      {visible.map((block, index) => (
        <Block
          key={block.id}
          id={block.id}
          enabled={draggable}
          spaced={layout !== 'phone'}
          highlighted={target?.kind === 'block' && target.id === block.id}
          className={cn(showsHeadings && index > 0 && layout !== 'phone' && 'mt-2', draggedSection && draggedSection.id === block.id && 'opacity-40')}
        >
          {showsHeadings && draggable && block.section && <Gap side="before" id={block.id} target={target} />}
          {showsHeadings && draggable && block.id === shownSections.at(-1) && <Gap side="after" id={block.id} target={target} />}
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
      {snoozed.length > 0 && (
        <div className={cn('flex flex-col', layout !== 'phone' && 'mt-2 gap-1')}>
          <SectionHeader title="Snoozed" block={snoozedBlock} isFolded={!showsSnoozed} phone={layout === 'phone'} toggle={() => setShowsSnoozed((shows) => !shows)} menu={null} />
          {showsSnoozed && snoozed.map((contact) => row(contact))}
        </div>
      )}
      {jump?.isBelow && pill}
      {rail.card}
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
          <DragOverlay dropAnimation={null}>
            {dragged ? <ContactAvatar contact={dragged} members={membersOf(dragged)} size={32} showsStatus={false} /> : null}
            {draggedSection ? <p className="w-fit max-w-full truncate rounded-[10px] bg-floating px-2.5 py-1.5 text-[12px] text-ink shadow-float">{draggedSection.name}</p> : null}
          </DragOverlay>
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
    <div ref={setNodeRef} className={cn('relative flex flex-col rounded-[12px]', spaced && 'gap-1', highlighted && 'bg-selection', className)}>
      {children}
    </div>
  )
}

/** The space before a section, or after the last: a line in it says a dragged section goes there. As wide as the list. */
function Gap({ side, id, target }: { side: SectionTarget['kind']; id: string; target: DropTarget | SectionTarget | null }) {
  const { setNodeRef } = useDroppable({ id: `${side}:${id}` })
  return (
    <div ref={setNodeRef} aria-hidden="true" className={cn('pointer-events-none absolute -inset-x-2.5 h-0.5 px-2.5', side === 'before' ? '-top-1.5' : '-bottom-1.5')}>
      {sameTarget(target, { kind: side, id }) && <div data-slot="section-gap" className="h-full rounded-full bg-new-line" />}
    </div>
  )
}

/**
 * The rows at least partly on screen, for the unread pill: watched in the list's scrolling parent.
 * Empty until the browser says, which shows no pill.
 */
function useRowsOnScreen(element: HTMLDivElement | null): Set<string> {
  const [shown, setShown] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    if (!element || typeof IntersectionObserver === 'undefined') return
    let scroller: HTMLElement | null = element.parentElement
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
    const padding = scroller && getComputedStyle(scroller)
    const margin = `${-(Number.parseFloat(padding?.scrollPaddingTop ?? '') || 0)}px 0px ${-(Number.parseFloat(padding?.scrollPaddingBottom ?? '') || 0)}px`
    const now = new Set<string>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.contactId
          if (!id) continue
          if (entry.isIntersecting) now.add(id)
          else now.delete(id)
        }
        setShown(new Set(now))
      },
      // What floats over the list hides a row as well as its end does.
      { root: scroller, rootMargin: margin }
    )
    // Rows come and go as chats move, fold and filter; a row whose text changes stays watched.
    const watched = new Set<HTMLElement>()
    const watch = () => {
      const rows = new Set(element.querySelectorAll<HTMLElement>('[data-contact-id]'))
      let gone = false
      for (const row of watched) {
        if (rows.has(row)) continue
        observer.unobserve(row)
        watched.delete(row)
        if (row.dataset.contactId) gone = now.delete(row.dataset.contactId) || gone
      }
      for (const row of rows) {
        if (watched.has(row)) continue
        observer.observe(row)
        watched.add(row)
      }
      if (gone) setShown(new Set(now))
    }
    watch()
    const changes = new MutationObserver(watch)
    changes.observe(element, { childList: true, subtree: true })
    return () => {
      changes.disconnect()
      observer.disconnect()
    }
  }, [element])
  return shown
}
