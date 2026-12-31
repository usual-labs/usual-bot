/**
 * A section's heading in the sidebar. Click it to fold the section; a folded heading shows what its
 * hidden rows would, so nothing waiting for you goes out of sight. Drag it to move the section. A
 * section's actions are its right-click menu (touch and hold on a phone) and its ⋯ button.
 */
import { useDraggable } from '@dnd-kit/core'
import { ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ContactIndicator } from '@/components/avatar/Badges'
import type { MenuEntry } from '@/components/menu'
import { ChatContextMenu, MoreButton } from '@/features/sidebar/ChatMenu'
import { sectionSpeech } from '@/features/sidebar/speech'
import type { SidebarBlock } from '@/model/sidebar/blocks'
import { cn } from '@/lib/utils'

export function SectionHeader({
  title,
  block,
  isFolded,
  phone,
  draggable = false,
  toggle,
  menu
}: {
  title: string
  block: SidebarBlock
  isFolded: boolean
  phone: boolean
  draggable?: boolean
  toggle: () => void
  /** The section's actions; `null` for Other, which only folds. */
  menu: (() => MenuEntry[]) | null
}) {
  const drag = useDraggable({ id: `section:${block.id}`, disabled: !draggable })
  const button = (
    <button
      ref={drag.setNodeRef}
      type="button"
      {...drag.listeners}
      onClick={toggle}
      aria-expanded={!isFolded}
      aria-label={`${title}, ${sectionSpeech(block, isFolded)}`}
      className={cn(
        'group/heading flex min-h-[30px] w-full items-center gap-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        phone ? 'px-4 pt-4 pb-1' : 'rounded-[10px] px-2.5 hover:bg-selection/60 active:bg-selection'
      )}
    >
      <span className={cn('truncate text-secondary-ink', phone ? 'text-[17px]' : 'text-[12px]')}>{title}</span>
      {/* Grok's phone app: the arrow follows the name. */}
      {phone && <Chevron folded={isFolded} phone />}
      <span className="flex-1" />
      {isFolded && (
        // The ⋯ takes its place while it shows, so it's where an open section has it.
        <span className={cn('inline-flex', menu && !phone && 'group-hover:opacity-0 group-has-focus-visible:opacity-0 group-has-[[aria-haspopup=menu][data-state=open]]:opacity-0')}>
          <ContactIndicator needsYou={block.needsYou} unreadCount={block.unreadCount} isMarkedUnread={block.hasMarkedUnread} />
        </span>
      )}
      {!phone && <Chevron folded={isFolded} phone={false} />}
    </button>
  )
  return (
    <div role="heading" aria-level={3} className="group relative">
      {menu ? <ChatContextMenu entries={menu}>{button}</ChatContextMenu> : button}
      {menu && !phone && <MoreButton label={`More for ${title}`} entries={menu} className="absolute top-[3px] right-7 bg-window" />}
    </div>
  )
}

/** With no pointer to hover, a phone always shows it. Folded, it's the sign there's more. */
function Chevron({ folded, phone }: { folded: boolean; phone: boolean }) {
  return (
    <ChevronDown
      aria-hidden="true"
      strokeWidth={phone ? 1.75 : 2.5}
      className={cn(
        'shrink-0 text-secondary-ink transition-transform',
        phone ? 'size-[15px] opacity-70' : 'size-[11px]',
        folded && '-rotate-90',
        !phone && !folded && 'opacity-0 group-hover/heading:opacity-100 group-focus-visible/heading:opacity-100'
      )}
    />
  )
}

/**
 * Types a section's name in place of its heading, in the heading's type and place. Esc keeps the old
 * name, and so does leaving it empty; any other way of leaving saves.
 */
export function SectionNameField({ name, phone, commit, cancel }: { name: string; phone: boolean; commit: (name: string) => void; cancel: () => void }) {
  const [draft, setDraft] = useState(name)
  const finished = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    // The menu that led here takes the focus back as it closes.
    const timer = setTimeout(() => {
      input.current?.focus()
      input.current?.select()
    }, 100)
    return () => clearTimeout(timer)
  }, [])
  const finish = () => {
    if (finished.current) return
    finished.current = true
    commit(draft)
  }
  const dismiss = () => {
    if (finished.current) return
    finished.current = true
    cancel()
  }
  return (
    <div className={cn('flex min-h-[30px] items-center gap-2 rounded-[10px] bg-selection px-2.5', phone && 'mx-4 mt-3')}>
      <input
        ref={input}
        aria-label="Section name"
        placeholder="Section name"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={finish}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            finish()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            dismiss()
          }
        }}
        className={cn('min-w-0 flex-1 bg-transparent text-ink outline-none', phone ? 'text-[17px]' : 'text-[12px]')}
      />
      {phone && (
        // A phone has no Esc.
        <button type="button" onPointerDown={(event) => event.preventDefault()} onClick={dismiss} className="text-[15px] text-secondary-ink hover:text-ink">
          Cancel
        </button>
      )}
    </div>
  )
}
