/**
 * A chat's menu in the sidebar (`rowMenu.ts`), on right-click or touch and hold, and the same menu
 * from a ⋯ button. Its items are worked out only when it opens, not for every row on every change.
 */
import { MoreHorizontal } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { ContextMenuEntries, DropdownMenuEntries, type MenuEntry } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

export function ChatContextMenu({ entries, children }: { entries: () => MenuEntry[]; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <ContextMenu onOpenChange={setOpen}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      {open && (
        <ContextMenuContent className="min-w-52 bg-floating shadow-float">
          <ContextMenuEntries entries={entries()} />
        </ContextMenuContent>
      )}
    </ContextMenu>
  )
}

/** The ⋯ for a menu that's also on right-click: shown on hover and keyboard focus. */
export function MoreButton({ label, entries, className }: { label: string; entries: () => MenuEntry[]; className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          className={cn(
            'inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-secondary-ink outline-none hover:bg-selection hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50',
            open ? 'opacity-100' : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100',
            className
          )}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <MoreHorizontal className="size-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      {open && (
        <DropdownMenuContent align="end" className="min-w-52 bg-floating shadow-float">
          <DropdownMenuEntries entries={entries()} />
        </DropdownMenuContent>
      )}
    </DropdownMenu>
  )
}

/** "⌥3" on a chat while ⌥ is held: the key that opens it (`ShortcutHint` in ChatShortcuts.swift). */
export function ShortcutHint({ number, label, className }: { number: number; label: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center rounded-[5px] border border-border bg-surface px-[5px] py-0.5 text-[11px] leading-none font-medium text-secondary-ink', className)}
    >
      {label}
      {number}
    </span>
  )
}
