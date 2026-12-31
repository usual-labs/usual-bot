/**
 * One menu, two ways in: right-click (or touch and hold) and a ⋯ button, as agreed for the web.
 * A menu is written once as `MenuEntry`s and drawn by `ContextMenuEntries` or `DropdownMenuEntries`.
 */
import type { LucideIcon } from 'lucide-react'
import {
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger
} from '@/components/ui/context-menu'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

export type MenuEntry =
  | { kind: 'item'; label: string; icon?: LucideIcon; onSelect: () => void; disabled?: boolean; destructive?: boolean; checked?: boolean; detail?: string; /** What a click does, at the end of the line, when the label is only what it's about. */ does?: string }
  | { kind: 'separator' }
  /** A line of words that does nothing, such as why the items above are off. */
  | { kind: 'note'; label: string }
  /** A row of glyphs across the top, such as a message's reactions. */
  | { kind: 'palette'; items: PaletteItem[] }
  | { kind: 'sub'; label: string; icon?: LucideIcon; entries: MenuEntry[]; disabled?: boolean }

export interface PaletteItem {
  glyph: string
  label: string
  checked?: boolean
  onSelect: () => void
}

/** One glyph of a palette, as a menu item of its own, so the arrow keys reach it. */
const paletteLook = (checked?: boolean) => cn('size-9 justify-center rounded-full p-0 text-[18px] leading-none', checked && 'bg-selection')

export const separator: MenuEntry = { kind: 'separator' }

/** Drops separators at either end and doubled ones, left by items that didn't apply. */
export function tidy(entries: MenuEntry[]): MenuEntry[] {
  const out: MenuEntry[] = []
  for (const entry of entries) {
    if (entry.kind === 'separator' && (out.length === 0 || out[out.length - 1].kind === 'separator')) continue
    out.push(entry)
  }
  while (out.length && out[out.length - 1].kind === 'separator') out.pop()
  return out
}

function Label({ entry }: { entry: Extract<MenuEntry, { kind: 'item' }> }) {
  const Icon = entry.icon
  return (
    <>
      {Icon ? <Icon aria-hidden="true" /> : <span className="size-4" aria-hidden="true" />}
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{entry.label}</span>
        {entry.detail && <span className="truncate text-[12px] text-secondary-ink">{entry.detail}</span>}
      </span>
      {entry.checked && <span className="ml-auto pl-3 text-secondary-ink">✓</span>}
      {entry.does && <span className="ml-auto pl-3 text-[12px] text-secondary-ink">{entry.does}</span>}
    </>
  )
}

export function ContextMenuEntries({ entries }: { entries: MenuEntry[] }) {
  return (
    <>
      {tidy(entries).map((entry, index) => {
        switch (entry.kind) {
          case 'separator':
            return <ContextMenuSeparator key={index} />
          case 'palette':
            return (
              <div key={index} role="group" className="flex">
                {entry.items.map((item) => (
                  <ContextMenuItem key={item.label} aria-label={item.label} title={item.glyph === '+' ? item.label : undefined} className={paletteLook(item.checked)} onSelect={item.onSelect}>
                    {item.glyph}
                  </ContextMenuItem>
                ))}
              </div>
            )
          case 'note':
            return (
              <ContextMenuLabel key={index} className="max-w-64 text-[12px] font-normal whitespace-normal text-secondary-ink">
                {entry.label}
              </ContextMenuLabel>
            )
          case 'sub': {
            const Icon = entry.icon
            return (
              <ContextMenuSub key={index}>
                <ContextMenuSubTrigger disabled={entry.disabled} className="gap-2">
                  {Icon ? <Icon className="size-4 text-muted-foreground" aria-hidden="true" /> : <span className="size-4" />}
                  {entry.label}
                </ContextMenuSubTrigger>
                <ContextMenuSubContent>
                  <ContextMenuEntries entries={entry.entries} />
                </ContextMenuSubContent>
              </ContextMenuSub>
            )
          }
          default:
            return (
              <ContextMenuItem key={index} disabled={entry.disabled} variant={entry.destructive ? 'destructive' : 'default'} onSelect={entry.onSelect}>
                <Label entry={entry} />
              </ContextMenuItem>
            )
        }
      })}
    </>
  )
}

export function DropdownMenuEntries({ entries }: { entries: MenuEntry[] }) {
  return (
    <>
      {tidy(entries).map((entry, index) => {
        switch (entry.kind) {
          case 'separator':
            return <DropdownMenuSeparator key={index} />
          case 'palette':
            return (
              <div key={index} role="group" className="flex">
                {entry.items.map((item) => (
                  <DropdownMenuItem key={item.label} aria-label={item.label} title={item.glyph === '+' ? item.label : undefined} className={paletteLook(item.checked)} onSelect={item.onSelect}>
                    {item.glyph}
                  </DropdownMenuItem>
                ))}
              </div>
            )
          case 'note':
            return (
              <DropdownMenuLabel key={index} className="max-w-64 text-[12px] font-normal whitespace-normal text-secondary-ink">
                {entry.label}
              </DropdownMenuLabel>
            )
          case 'sub': {
            const Icon = entry.icon
            return (
              <DropdownMenuSub key={index}>
                <DropdownMenuSubTrigger disabled={entry.disabled} className="gap-2">
                  {Icon ? <Icon className="size-4 text-muted-foreground" aria-hidden="true" /> : <span className="size-4" />}
                  {entry.label}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuEntries entries={entry.entries} />
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )
          }
          default:
            return (
              <DropdownMenuItem key={index} disabled={entry.disabled} variant={entry.destructive ? 'destructive' : 'default'} onSelect={entry.onSelect}>
                <Label entry={entry} />
              </DropdownMenuItem>
            )
        }
      })}
    </>
  )
}
