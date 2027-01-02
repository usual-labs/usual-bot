/** Beside a setting's name: shown while it's the same on all your devices, and on the others as you point at the row or tab to it. */
import { MonitorSmartphone } from 'lucide-react'
import { DropdownMenuEntries } from '@/components/menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useSync } from '@/features/settings/useSync'
import { cn } from '@/lib/utils'
import type { SyncedId } from '@/model/settings/syncedList'

/** The row around it is a `group/sync`. */
export function SyncMark({ id, label }: { id: SyncedId; label: string }) {
  const sync = useSync(id)
  if (!sync) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Sync ${label}: ${sync.isSynced ? 'on' : 'off'}`}
        className={cn(
          // Taller than the words' line, without moving them.
          '-my-1 grid size-6 shrink-0 place-items-center rounded-md text-secondary-ink outline-none hover-fill focus-visible:bg-selection data-[state=open]:bg-selection',
          !sync.isSynced && 'opacity-0 group-hover/sync:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100'
        )}
      >
        <MonitorSmartphone aria-hidden="true" className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuEntries entries={sync.entries} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
