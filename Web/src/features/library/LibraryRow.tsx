/** One item of the Library, a picture or an icon, its name, and where and when it was sent. */
import { Ellipsis, File, FileAudio, FileVideo, Image as ImageIcon, Link as LinkIcon, LoaderCircle } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useMemo } from 'react'
import { ContextMenuEntries, DropdownMenuEntries, type MenuEntry } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { stamp } from '@/features/sidebar/speech'
import { useChatPicture } from '@/features/thread/chatPicture'
import { MediaContext, type MediaSource } from '@/features/thread/mediaSource'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type LibraryItem, libraryHost, libraryName } from '@/model/library/library'
import { opensFiles, roomFileAddress, roomFileAt } from '@/model/rooms/roomFiles'

interface RowProps {
  gateway: GatewayModel
  item: LibraryItem
  chat: Contact
  /** Says which chat it's from; a chat's own Space needn't. */
  namesChat?: boolean
  opening: boolean
  actions: MenuEntry[]
  onOpen: () => void
  /** Quick Look, in the desktop app: there a click only chooses the row, as in a Mac's list. */
  onLook: (() => void) | null
}

/** Up and down go from row to row, as in a list. */
function moveBy(event: KeyboardEvent<HTMLElement>, by: number) {
  const rows = [...(event.currentTarget.closest('ul')?.querySelectorAll<HTMLElement>('[data-library-row]') ?? [])]
  const next = rows[rows.indexOf(event.currentTarget) + by]
  if (!next) return
  event.preventDefault()
  next.focus()
}

/** Right-click or ⋯ has the rest. */
export function LibraryRow({ gateway, item, chat, namesChat = true, opening, actions, onOpen, onLook }: RowProps) {
  const detail = rowDetail(item, namesChat ? chat : null)
  const name = libraryName(item)
  const kindWord = item.kind === 'image' ? 'Image' : item.kind === 'file' ? 'File' : 'Link'
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <li className="group flex items-center gap-1 px-2">
          <button
            type="button"
            data-library-row=""
            // Return and a screen reader's press come as a click with no count.
            onClick={(event) => (onLook === null || event.detail === 0) && onOpen()}
            onDoubleClick={onLook === null ? undefined : onOpen}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') moveBy(event, 1)
              else if (event.key === 'ArrowUp') moveBy(event, -1)
              else if (event.key === ' ' && onLook !== null) {
                event.preventDefault()
                onLook()
              }
            }}
            aria-label={`${kindWord}, ${name}, ${detail}`}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[10px] px-2 py-1.5 text-left outline-none hover:bg-selection focus:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Thumbnail gateway={gateway} item={item} sessionId={chat.chatId ?? null} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[14px] font-medium text-ink">{name}</span>
              <span className="truncate text-[12.5px] text-secondary-ink">{detail}</span>
            </span>
            {opening && <LoaderCircle role="status" aria-label="Opening" className="size-4 shrink-0 animate-spin text-secondary-ink" />}
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`More for ${name}`}
                className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-secondary-ink outline-none hover:bg-selection hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <Ellipsis className="size-4" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44 bg-floating shadow-float">
              <DropdownMenuEntries entries={actions} />
            </DropdownMenuContent>
          </DropdownMenu>
        </li>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-44 bg-floating shadow-float">
        <ContextMenuEntries entries={actions} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** "docs.example.com · Atlas · Yesterday", or "Launch crew · Scribe · 10:42". */
function rowDetail(item: LibraryItem, chat: Contact | null): string {
  const parts: string[] = []
  const host = libraryHost(item)
  if (host && item.title !== item.address) parts.push(host)
  if (chat) parts.push(chat.name)
  // Who sent it, where the chat's name doesn't say: you, or a room's member.
  if (item.author.kind === 'you') parts.push('You')
  else if (item.author.kind === 'member') parts.push(item.author.name)
  if (item.date !== null) parts.push(stamp(item.date))
  return parts.join(' · ')
}

/** A small picture of an image on the gateway, or an icon for what it is. */
function Thumbnail({ gateway, item, sessionId }: { gateway: GatewayModel; item: LibraryItem; sessionId: string | null }) {
  const room = item.roomFile ? gateway.room(item.contactId) : null
  const source = useMemo<MediaSource>(
    () => ({ gatewayId: gateway.id, profile: item.profile, sessionId, isDemo: gateway.isDemo, openFile: () => undefined, isOnline: gateway.linkState.isOnline, roomFile: (address) => (room ? roomFileAt(room, address) : null) }),
    [gateway.id, gateway.isDemo, gateway.linkState.isOnline, item.profile, sessionId, room]
  )
  const shows = item.kind === 'image' && !item.isWeb && (!item.roomFile || (room !== null && opensFiles(room)))
  return (
    <span aria-hidden="true" className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-[8px] border border-border bg-selection text-secondary-ink">
      {shows ? (
        <MediaContext.Provider value={source}>
          <Picture path={item.roomFile ? roomFileAddress(item.roomFile) : item.address} fallback={<KindIcon item={item} />} />
        </MediaContext.Provider>
      ) : (
        <KindIcon item={item} />
      )}
    </span>
  )
}

function Picture({ path, fallback }: { path: string; fallback: ReactNode }) {
  const { phase } = useChatPicture(path)
  return phase.kind === 'ready' ? <img src={phase.url} alt="" className="size-full object-cover" /> : <>{fallback}</>
}

function KindIcon({ item }: { item: LibraryItem }) {
  const Icon = item.kind === 'link' ? LinkIcon : item.kind === 'image' ? ImageIcon : /\.(mp3|m4a|wav|ogg|opus|flac|aac)$/i.test(item.title) ? FileAudio : /\.(mp4|mov|webm|mkv|m4v)$/i.test(item.title) ? FileVideo : File
  return <Icon className="size-4" />
}
