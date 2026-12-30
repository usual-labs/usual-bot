/**
 * A Bot's Space: the artifacts it made, then the files, pictures and links from its chat, newest first and each
 * once, and its side chats. A room's has what was shared in the room. A click opens an artifact or a file as a
 * tab beside it, and a link in the browser.
 */
import { AppWindowMac, ArrowUpRight, LayoutGrid, LoaderCircle, PanelRight, X } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { IconButton } from '@/components/IconButton'
import type { MenuEntry } from '@/components/menu'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ArtifactTiles, useSpaceArtifacts } from '@/features/artifacts/ArtifactTiles'
import { opensInApp } from '@/features/files/fileActions'
import { LibraryRow } from '@/features/library/LibraryRow'
import { useSpace } from '@/features/library/useLibrary'
import { useLibraryItems } from '@/features/library/useLibraryItems'
import { tabPath, useShellNavigation } from '@/features/shell/navigation'
import { openInOwnWindow } from '@/features/shell/ownWindows'
import { SideChatRows } from '@/features/sideChats/SideChatRows'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { LibraryItem, LibraryKind } from '@/model/library/library'
import { useModel } from '@/model/observable'
import { fileIn, fileTab, type ShownFile } from '@/model/pane/tabs'

const kinds: { kind: LibraryKind; title: string; none: string }[] = [
  { kind: 'file', title: 'Files', none: 'No files yet.' },
  { kind: 'image', title: 'Pictures', none: 'No pictures yet.' },
  { kind: 'link', title: 'Links', none: 'No links yet.' }
]

export function SpaceView({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const navigation = useShellNavigation()
  const held = useSpace(gateway, contact)
  const isRoom = contact.kind === 'room'
  const isOnline = useSyncExternalStore(gateway.subscribe, () => gateway.linkState.isOnline)
  const [picked, setPicked] = useState<LibraryKind | 'sideChat' | null>(null)
  const sideChats = useModel(gateway.sideChats)
  const asides = sideChats.of(contact.id)
  const artifacts = useSpaceArtifacts(gateway, contact)
  useEffect(() => {
    if (!isRoom && isOnline) void sideChats.refresh(contact.id)
  }, [sideChats, contact.id, isRoom, isOnline])
  const { opening, problem, dismissProblem, open, actions } = useLibraryItems(gateway, (item) => navigation.openContact(item.contactId, { messageId: item.itemId }))

  const items = held?.items ?? []
  // Until you pick, the first that has any.
  const shows = picked ?? kinds.find(({ kind }) => items.some((item) => item.kind === kind))?.kind ?? (asides.length > 0 ? 'sideChat' : 'file')
  const shown = items.filter((item) => item.kind === shows)
  const note = !isOnline && !gateway.isDemo ? 'Offline, so only what’s on this device shows.' : held?.isPartial ? 'Older files and links aren’t loaded yet.' : null

  const opens = (item: LibraryItem): MenuEntry[] | undefined => {
    const file = fileOf(contact, item)
    if (!file) return undefined
    return [
      { kind: 'item', label: 'Open', icon: PanelRight, onSelect: () => navigation.openTab(file) },
      { kind: 'item', label: 'Open in New Window', icon: AppWindowMac, onSelect: () => openInOwnWindow(tabPath(gateway.id, contact.id, file)) },
      ...(opensInApp ? [{ kind: 'item', label: 'Open in Its App', icon: ArrowUpRight, onSelect: () => open(item) } satisfies MenuEntry] : [])
    ]
  }

  return (
    <section aria-label={`${contact.name}’s Space`} className="flex h-full flex-col bg-pane" data-slot="space">
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        <header className="flex flex-col gap-3 px-5 pt-5 pb-2">
          <div>
            <h2 className="m-0 truncate text-[17px] font-semibold text-ink">{contact.name}’s Space</h2>
            <p className="m-0 text-[13px] text-secondary-ink">{isRoom ? 'What everyone shared in this room' : `What ${contact.name} made, and what you shared`}</p>
          </div>
          <ArtifactTiles gateway={gateway} contact={contact} artifacts={artifacts} />
          <ToggleGroup type="single" value={shows} onValueChange={(value) => value && setPicked(value as LibraryKind | 'sideChat')} aria-label="Kind" variant="outline" size="sm">
            {kinds.map(({ kind, title }) => (
              <ToggleGroupItem key={kind} value={kind}>
                {title}
              </ToggleGroupItem>
            ))}
            {!isRoom && <ToggleGroupItem value="sideChat">Side Chats</ToggleGroupItem>}
          </ToggleGroup>
        </header>
        {shows === 'sideChat' ? (
          asides.length > 0 ? (
            <SideChatRows gateway={gateway} contact={contact} chats={asides} />
          ) : (
            <p role="status" className="m-0 px-5 py-6 text-[13px] text-pretty text-secondary-ink">
              No side chats yet. Start one from +, or with Take This Aside on a message.
            </p>
          )
        ) : !held || held.isLoading ? (
          <div role="status" aria-label={`Loading ${contact.name}’s Space`} className="flex justify-center py-10">
            <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
          </div>
        ) : items.length === 0 && artifacts.length === 0 ? (
          <div role="status" className="flex flex-col items-center gap-1.5 px-8 py-14 text-center">
            <LayoutGrid className="mb-1 size-7 text-secondary-ink" strokeWidth={1.5} aria-hidden="true" />
            <p className="m-0 text-[15px] font-semibold text-ink">Nothing here yet</p>
            <p className="m-0 text-[13px] text-pretty text-secondary-ink">{isRoom ? 'Files, pictures and links from this room show here.' : `Files, pictures and links from your chat with ${contact.name} show here.`}</p>
          </div>
        ) : shown.length === 0 ? (
          <p role="status" className="m-0 px-5 py-6 text-[13px] text-secondary-ink">
            {kinds.find(({ kind }) => kind === shows)?.none}
          </p>
        ) : (
          <ul aria-label={kinds.find(({ kind }) => kind === shows)?.title} className="flex flex-col px-1 py-1">
            {shown.map((item) => {
              const file = fileOf(contact, item)
              return <LibraryRow key={item.id} gateway={gateway} item={item} chat={contact} namesChat={false} opening={opening === item.id} actions={actions(item, opens(item))} onOpen={() => (file ? navigation.openTab(file) : open(item))} onLook={null} />
            })}
          </ul>
        )}
        {note && shows !== 'sideChat' && held && !held.isLoading && <p className="m-0 px-5 pt-2 pb-4 text-[12.5px] text-secondary-ink">{note}</p>}
      </div>
      {problem && (
        <div role="alert" className="flex items-center gap-2 border-t border-border px-4 py-2 text-[12.5px] text-ink">
          <span className="flex-1">{problem}</span>
          <IconButton label="Dismiss" icon={X} size={24} onClick={dismissProblem} />
        </div>
      )}
    </section>
  )
}

/** What a click opens beside the chat; `null` for what's on the web. */
function fileOf(contact: Contact, item: LibraryItem): ShownFile | null {
  if (item.isWeb) return null
  if (item.roomFile) return { kind: 'roomFile', id: item.roomFile.attachmentId, name: item.title }
  return fileIn(contact, fileTab(item.address, item.profile ?? undefined, item.title))
}
