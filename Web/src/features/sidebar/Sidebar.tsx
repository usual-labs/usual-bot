/**
 * The chats on the left of a wide page: Sidebar toggle, Search, Filter and New at the top; the list; then
 * the Mac app's own update and the connection with what needs you at the foot (SidebarFooter.tsx). Drag its edge to resize it; narrower than a list fits, it's the rail of avatars.
 */
import { PanelLeft, Plus, Search, UserPlus, Users } from 'lucide-react'
import { type PointerEvent as ReactPointerEvent, useRef } from 'react'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { emptyListText, offersTryAgain } from '@/gateway/linkStatus'
import { withShortcut } from '@/features/shell/keyboard'
import { useShellNavigation } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { ContactList } from '@/features/sidebar/ContactList'
import { GatewayCards } from '@/features/sidebar/GatewayCards'
import { ListScroller } from '@/features/sidebar/ListScroller'
import { MacUpdateCard } from '@/features/sidebar/MacUpdateCard'
import { SidebarFooter } from '@/features/sidebar/SidebarFooter'
import { FilterButton } from '@/features/sidebar/SidebarFilter'
import { dragged, settledWidth } from '@/features/sidebar/sidebarWidth'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { cn } from '@/lib/utils'

export interface SidebarWidthControl {
  /** The width the sidebar shows at. */
  width: number
  isRail: boolean
  /** The window leaves room for the full list beside the chat, so Expand Sidebar can do something. */
  canLeaveRail: boolean
  isDragging: boolean
  drag(width: number | null): void
  settle(width: number): void
}

export function Sidebar({
  app,
  gateway,
  size,
  selected,
  numbers,
  numberKey
}: {
  app: AppModel
  gateway: GatewayModel
  size: SidebarWidthControl
  selected: string | null
  numbers: Map<string, number>
  numberKey: string
}) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const { isRail } = size
  const contacts = gateway.sidebarContacts

  return (
    <aside
      aria-label="Chats"
      className={cn('relative flex h-full shrink-0 flex-col bg-window select-none', !size.isDragging && 'motion-safe:transition-[width] motion-safe:duration-250')}
      style={{ width: size.width }}
    >
      {/* Its empty left holds the Mac app's traffic lights, and dragging it moves that window. */}
      <div className={cn('desktop-drag relative z-10 flex h-[54px] shrink-0 items-center', isRail ? 'justify-center' : 'justify-end px-2.5')}>
        {!isRail && (
          <div className="flex items-center gap-0.5 rounded-full bg-floating p-0.5 shadow-float">
            <IconButton look="plain" size={32} label="Collapse Sidebar" tip={withShortcut('Collapse Sidebar', 'toggleSidebar')} icon={PanelLeft} onClick={shell.toggleSidebar} />
            <IconButton look="plain" size={32} label="Search" tip={withShortcut('Search', 'search')} icon={Search} onClick={() => shell.setPalette(true)} />
            <FilterButton gateway={gateway} />
            <NewButton gateway={gateway} />
          </div>
        )}
      </div>

      <ListScroller room="[--list-above:54px] [--list-below:44px]">
        {contacts.length ? (
          <ContactList
            gateway={gateway}
            layout={isRail ? 'rail' : 'mac'}
            query=""
            selected={selected}
            onOpen={(id) => navigation.openContact(id)}
            onRemoved={(id, next) => {
              // The chat below it opens, or the one above; with none left, nothing.
              if (id !== selected) return
              if (next) navigation.openContact(next, { replace: true })
              else navigation.closeChat()
            }}
            numbers={numbers}
            numberKey={numberKey}
          />
        ) : (
          !isRail && <EmptyList gateway={gateway} />
        )}
      </ListScroller>

      <footer className={cn('relative z-10 flex shrink-0 flex-col gap-2 pt-2 pb-(--window-foot)', isRail ? 'items-center' : 'px-2.5')}>
        {isRail && size.canLeaveRail && <IconButton size={32} label="Expand Sidebar" tip={withShortcut('Expand Sidebar', 'toggleSidebar')} icon={PanelLeft} onClick={shell.toggleSidebar} />}
        <GatewayCards gateway={gateway} isRail={isRail} />
        <MacUpdateCard isRail={isRail} />
        <SidebarFooter app={app} gateway={gateway} compact={isRail} width={size.width} />
      </footer>

      <ResizeEdge size={size} />
    </aside>
  )
}

/** The +: New Bot and New Room. A room seats two Bots or more. */
export function NewButton({ gateway, look = 'plain', size = 32 }: { gateway: GatewayModel; look?: 'plain' | 'round'; size?: number }) {
  const shell = useShell()
  const bots = gateway.contacts.filter((contact) => contact.kind === 'agent').length + gateway.hiddenBots.length
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="New Bot or Room"
              className={cn(
                'inline-flex shrink-0 items-center justify-center rounded-full text-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                look === 'round' ? 'bg-floating shadow-float hover-fill' : 'text-secondary-ink hover-fill hover:text-ink'
              )}
              style={{ width: size, height: size }}
            >
              <Plus className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">New Bot or Room</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="min-w-44 bg-floating shadow-float">
        <DropdownMenuItem onSelect={shell.newBot}>
          <UserPlus aria-hidden="true" />
          New Bot
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={shell.newRoom} disabled={bots < 2}>
          <Users aria-hidden="true" />
          New Room
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The list with nothing in it. Offline, the app retries by itself; Try Again doesn't wait for the next try. */
export function EmptyList({ gateway, large = false }: { gateway: GatewayModel; large?: boolean }) {
  const state = gateway.linkState
  const loading = state.kind === 'online' && gateway.rosterReads === 0 && !gateway.isDemo
  return (
    <div className={cn('flex flex-col items-center gap-3 px-5 py-10 text-center text-secondary-ink', large ? 'text-[15px]' : 'text-[13px]')}>
      <p>{loading ? 'Loading your Bots…' : emptyListText(state)}</p>
      {offersTryAgain(state) && (
        <Button size="sm" variant="secondary" onClick={() => gateway.reconnect()}>
          Try Again
        </Button>
      )}
    </div>
  )
}

/** The sidebar's edge: drag it to resize. Let go narrower than a list fits and it settles on the rail. */
function ResizeEdge({ size }: { size: SidebarWidthControl }) {
  const start = useRef<{ x: number; width: number } | null>(null)
  const current = useRef(size.width)
  const move = (event: ReactPointerEvent) => {
    if (!start.current) return
    current.current = dragged(start.current.width, event.clientX - start.current.x)
    size.drag(current.current)
  }
  const end = () => {
    if (!start.current) return
    const from = start.current.width
    start.current = null
    size.drag(null)
    size.settle(settledWidth(current.current, from))
  }
  return (
    <div
      aria-hidden="true"
      className="absolute top-0 -right-1 bottom-0 z-10 w-2 cursor-col-resize touch-none"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = { x: event.clientX, width: size.width }
        current.current = size.width
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    />
  )
}
