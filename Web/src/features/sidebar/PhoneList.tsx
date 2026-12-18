/**
 * Port of the iPhone's chat list in UsualUI/RootView.swift (`ContactsSplitView`'s iOS branch and
 * `phoneSettingsButton`).
 *
 * A narrow page is laid out as the iPhone app: Settings (its dot the gateway's state), the link's
 * pill once it has held a moment, Library, Filter, Routines and New at the top; the list; a search field at the foot that
 * filters the list and searches messages below it.
 */
import { Search, Settings, X } from 'lucide-react'
import { useState } from 'react'
import { linkNote, linkStatusText } from '@/gateway/linkStatus'
import { LinkPill, useDelayedNote } from '@/features/shell/LinkNotes'
import { useShellNavigation } from '@/features/shell/navigation'
import { UpdateNotices } from '@/features/shell/UpdateBanner'
import type { UpdateWatch } from '@/features/shell/updates'
import { SearchResults } from '@/features/search/SearchResults'
import { LibraryButton } from '@/features/library/LibraryView'
import { ContactList } from '@/features/sidebar/ContactList'
import { linkDotClass } from '@/features/sidebar/GatewayStatusButton'
import { EmptyList, NewButton } from '@/features/sidebar/Sidebar'
import { useWorthDoingCount, WorthDoingMark } from '@/features/settings/gateway/WorthDoingRow'
import { FilterButton } from '@/features/sidebar/SidebarFilter'
import { RoutinesButton } from '@/features/routines/RoutinesButton'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { cn } from '@/lib/utils'

const noNumbers = new Map<string, number>()

export function PhoneList({ gateway, watch, selected }: { gateway: GatewayModel; watch: UpdateWatch; selected: string | null }) {
  const navigation = useShellNavigation()
  const [query, setQuery] = useState('')
  const state = gateway.linkState
  const worthDoing = useWorthDoingCount(gateway)
  const note = useDelayedNote(linkNote(state))
  const contacts = gateway.sidebarContacts
  const searching = query.trim() !== ''

  return (
    <div className="flex h-full min-h-0 flex-col bg-window">
      <header className="grid h-[60px] shrink-0 grid-cols-[1fr_auto_1fr] items-center px-4">
        <div>
          <button
            type="button"
            aria-label="Settings"
            aria-description={linkStatusText(state)}
            onClick={() => navigation.openSettings()}
            className="relative inline-flex size-11 cursor-pointer items-center justify-center rounded-full bg-floating text-ink shadow-float outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Settings className="size-5" strokeWidth={1.75} aria-hidden="true" />
            <span aria-hidden="true" className={cn('absolute right-2 bottom-2 size-2 rounded-full ring-2 ring-floating', linkDotClass(state))} />
            <WorthDoingMark count={worthDoing} className="absolute top-2 right-2" />
          </button>
        </div>
        <div>{note && <LinkPill note={note} onClick={() => navigation.openSettings('gateway')} />}</div>
        <div className="flex justify-end gap-2">
          <LibraryButton gateway={gateway} size={44} />
          <FilterButton gateway={gateway} look="round" size={44} />
          <RoutinesButton gateway={gateway} size={44} />
          <NewButton gateway={gateway} look="round" size={44} />
        </div>
      </header>
      <h1 className="sr-only">Chats</h1>

      <nav aria-label="Chat list" className="thin-scroll min-h-0 flex-1 overflow-y-auto pb-4">
        <UpdateNotices watch={watch} className="px-4 pb-3" />
        {contacts.length ? (
          <ContactList
            gateway={gateway}
            layout="phone"
            query={query}
            selected={selected}
            onOpen={(id) => navigation.openContact(id)}
            onRemoved={() => {}}
            numbers={noNumbers}
            numberKey=""
          />
        ) : (
          <EmptyList gateway={gateway} large />
        )}
        {searching && <SearchResults gatewayId={gateway.id} query={query} variant="list" />}
      </nav>

      <div className="shrink-0 px-4 pt-2 pb-[max(12px,env(safe-area-inset-bottom))]">
        <label className="flex h-11 items-center gap-2 rounded-full bg-floating px-4 shadow-float focus-within:ring-[3px] focus-within:ring-ring/50">
          <Search className="size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
          <input
            type="search"
            aria-label="Search chats and messages"
            placeholder="Search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setQuery('')
            }}
            className="min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-secondary-ink [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button type="button" aria-label="Clear Search" onClick={() => setQuery('')} className="cursor-pointer text-secondary-ink">
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </label>
      </div>
    </div>
  )
}
