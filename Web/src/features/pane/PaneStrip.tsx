/**
 * The side pane's tabs along its top, as Chrome's: Space first, then what you opened, each with a close
 * button and a menu, and + for another. They shrink to fit, to their icon at the least. The strip's empty part
 * moves the window.
 */
import { AppWindowMac, PanelRightClose, Plus, X } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { IconButton } from '@/components/IconButton'
import { ContextMenuEntries, DropdownMenuEntries, type MenuEntry, separator } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { tabIcon, type TabNames, tabTitle } from '@/features/pane/tabWords'
import { useTabDrag } from '@/features/pane/useTabDrag'
import { withShortcut } from '@/features/shell/keyboard'
import { cn } from '@/lib/utils'
import type { Contact } from '@/model/contact'
import { allTabs, chosenTab, type Pane, type PaneTab, type PaneTabKind, tabKey } from '@/model/pane/tabs'

/** A tab and its content name each other, for screen readers. */
export const tabIds = (key: string) => ({ tab: `pane-tab-${key}`, content: `pane-content-${key}` })

export interface PaneStripProps {
  contact: Contact
  pane: Pane
  working: Partial<Record<PaneTabKind, boolean>>
  names: Required<TabNames>
  /** It stays when you close the others, and has no close button. */
  isPinned: (tab: PaneTab) => boolean
  /** What else its menu has. */
  extras: (tab: PaneTab) => MenuEntry[]
  choose: (tab: PaneTab) => void
  close: (key: string) => void
  closeOthers: (key: string) => void
  move: (key: string, place: number) => void
  openInWindow: (key: string) => void
  /** What + offers; its menu is open while `adding`. */
  additions: MenuEntry[]
  adding: boolean
  setAdding: (adding: boolean) => void
  /** Over the chat, whose pane button is under it: the strip has its own. */
  onHide: (() => void) | null
}

export function PaneStrip({ contact, pane, working, names, isPinned, extras, choose, close, closeOthers, move, openInWindow, additions, adding, setAdding, onHide }: PaneStripProps) {
  const tabs = allTabs(pane)
  const chosen = tabKey(chosenTab(pane))
  const { drag, handlers } = useTabDrag({ move, open: openInWindow })
  const dragged = drag?.out && tabs.find((tab) => tabKey(tab) === drag.key)

  const step = (event: KeyboardEvent<HTMLElement>, place: number) => {
    const next = tabs[place]
    if (!next) return
    event.preventDefault()
    choose(next)
    document.getElementById(tabIds(tabKey(next)).tab)?.focus()
  }

  return (
    <header className="desktop-drag flex h-[44px] shrink-0 items-end gap-0.5 bg-window px-2">
      <div role="tablist" aria-label={`${contact.name}’s tabs`} className="flex min-w-0 items-end gap-0.5 overflow-x-auto [scrollbar-width:none]">
        {tabs.map((tab, place) => {
          const key = tabKey(tab)
          const isSpace = tab.kind === 'space'
          const isChosen = key === chosen
          const title = tabTitle(tab, contact, pane.tabs, names)
          const isWorking = tab.kind === 'sideChat' ? names.sideChats.threads.get(tab.id)?.state.isRunning : working[tab.kind]
          /** Its Bot opened it, and you haven't looked. */
          const isNew = pane.unseen?.includes(key) === true
          const Icon = tabIcon(tab, contact, names)
          const stays = isSpace || isPinned(tab)
          const menu: MenuEntry[] = [
            { kind: 'item', label: 'Open in New Window', icon: AppWindowMac, onSelect: () => openInWindow(key) },
            ...extras(tab),
            separator,
            { kind: 'item', label: 'Close Tab', icon: X, onSelect: () => close(key) },
            { kind: 'item', label: 'Close Other Tabs', disabled: pane.tabs.length < 2, onSelect: () => closeOthers(key) }
          ]
          const item = (
            <div
              role="presentation"
              data-no-drag=""
              data-tab={isSpace ? undefined : key}
              className={cn(
                'group/tab relative flex h-[34px] items-center rounded-t-[9px] text-[12.5px]',
                // By its width and not a flex basis: a container's contents don't count towards the strip's own width.
                isSpace ? 'shrink-0' : '@container w-44 min-w-9 shrink',
                isChosen ? 'bg-pane font-medium text-ink' : 'text-secondary-ink hover-fill',
                drag?.key === key && 'opacity-60'
              )}
              // The wheel's button closes a tab, as in a browser.
              onAuxClick={(event) => event.button === 1 && !isSpace && close(key)}
            >
              <button
                type="button"
                role="tab"
                id={tabIds(key).tab}
                aria-selected={isChosen}
                aria-controls={tabIds(key).content}
                aria-description={isWorking ? (tab.kind === 'sideChat' ? `${contact.name} is replying` : `${contact.name} is using it`) : isNew ? 'New' : undefined}
                tabIndex={isChosen ? 0 : -1}
                title={title}
                className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-t-[9px] pl-2.5 pr-2.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset @[72px]:not-last:pr-7"
                {...(!isSpace && handlers(key))}
                onPointerDownCapture={(event) => event.button === 0 && choose(tab)}
                onClick={() => !isChosen && choose(tab)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowLeft') step(event, place - 1)
                  else if (event.key === 'ArrowRight') step(event, place + 1)
                  else if (event.key === 'Home') step(event, 0)
                  else if (event.key === 'End') step(event, tabs.length - 1)
                  else if ((event.key === 'Delete' || event.key === 'Backspace') && !isSpace) {
                    event.preventDefault()
                    close(key)
                  }
                }}
              >
                {isWorking ? (
                  <span aria-hidden="true" className="mx-1 size-2 shrink-0 rounded-full bg-online" />
                ) : (
                  <span aria-hidden="true" className="relative shrink-0">
                    <Icon className="size-4" strokeWidth={1.75} />
                    {isNew && <span className="absolute -top-0.5 -right-0.5 size-[7px] rounded-full bg-new-line" />}
                  </span>
                )}
                <span className="truncate @max-[56px]:hidden">{title}</span>
              </button>
              {!stays && (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={`Close ${title}`}
                  onClick={() => close(key)}
                  className={cn(
                    'absolute right-1.5 hidden size-5 items-center justify-center rounded-[5px] text-secondary-ink outline-none hover-fill hover:text-ink @[72px]:inline-flex',
                    !isChosen && 'opacity-0 group-hover/tab:opacity-100'
                  )}
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              )}
            </div>
          )
          if (isSpace) return <div key={key} role="presentation">{item}</div>
          return (
            <ContextMenu key={key}>
              <ContextMenuTrigger asChild>{item}</ContextMenuTrigger>
              <ContextMenuContent className="min-w-48 bg-floating shadow-float">
                <ContextMenuEntries entries={menu} />
              </ContextMenuContent>
            </ContextMenu>
          )
        })}
      </div>
      <DropdownMenu open={adding} onOpenChange={setAdding}>
        <DropdownMenuTrigger asChild>
          <IconButton label="New Tab" tip={withShortcut('New Tab', 'newTab')} icon={Plus} look="plain" size={28} className="mb-[3px] ml-0.5 rounded-[8px]" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-52 bg-floating shadow-float">
          <DropdownMenuEntries entries={additions} />
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="flex-1" />
      {onHide && <IconButton label="Hide Side Pane" tip={withShortcut('Hide Side Pane', 'togglePane')} icon={PanelRightClose} look="plain" size={28} className="mb-[3px]" onClick={onHide} />}
      {drag?.out &&
        dragged &&
        createPortal(
          <div aria-hidden="true" className="pointer-events-none fixed z-50 max-w-60 truncate rounded-[9px] bg-floating px-3 py-1.5 text-[12.5px] text-ink shadow-float" style={{ left: drag.out.x + 12, top: drag.out.y + 8 }}>
            Open {tabTitle(dragged, contact, pane.tabs, names)} in a New Window
          </div>,
          document.body
        )}
    </header>
  )
}
