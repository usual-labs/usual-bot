/**
 * Port of UsualUI/Library/LibraryView.swift, LibraryRow.swift and LibraryItem+Name.swift: every
 * file, image and link from your chats and rooms, newest first. Filter by kind and chat, search by
 * name, open or download each, and Show in Chat goes to its message. Built from what this browser
 * holds (`library.ts`), and says so when that isn't everything.
 *
 * Where the Mac opens a file in its app or Quick Look, the page opens it in a new tab (the browser
 * shows what it can and downloads the rest), or downloads it. Pictures on the web show as an icon:
 * a thumbnail would fetch from a site the message names.
 */
import { ArrowUpRight, Copy, Download, Ellipsis, File, FileAudio, FileVideo, Image as ImageIcon, LibraryBig, Link as LinkIcon, LoaderCircle, MessageSquareText, X } from 'lucide-react'
import { type ReactNode, useDeferredValue, useEffect, useId, useMemo, useState } from 'react'
import { announce } from '@/components/announce'
import { IconButton, type IconButtonLook } from '@/components/IconButton'
import { ContextMenuEntries, DropdownMenuEntries, type MenuEntry } from '@/components/menu'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { loadFile } from '@/features/files/fileSource'
import { describeError } from '@/gateway/errors'
import { copyText } from '@/features/shell/chatLinks'
import { useShellNavigation } from '@/features/shell/navigation'
import { type ShellUI, useShell } from '@/features/shell/ShellContext'
import { withShortcut } from '@/features/shell/keyboard'
import { MediaContext, type MediaSource, useGatewayFile } from '@/features/thread/mediaSource'
import { stamp } from '@/features/sidebar/speech'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type LibraryContents, type LibraryItem, type LibraryKind, libraryContents, libraryHost, libraryMatches, libraryRevision } from '@/model/library/library'
import { useModel } from '@/model/observable'
import { isDesktop } from '@/lib/desktop'

export function openLibrary(shell: ShellUI, gateway: GatewayModel) {
  shell.showDialog((close) => <LibraryView gateway={gateway} close={close} />)
}

/**
 * Opens the Library: in the sidebar's footer and the phone's chat list. Its key, ⌃⇧⌘L (Ctrl+Alt+Shift+L
 * elsewhere) where the Mac app has ⇧⌘L, which Safari takes for its sidebar, is the shell's.
 */
export function LibraryButton({ gateway, look = 'round', size = 36 }: { gateway: GatewayModel; look?: IconButtonLook; size?: number }) {
  const shell = useShell()
  return (
    <IconButton
      label="Library"
      tip={withShortcut('Library: files, images and links from your chats', 'library')}
      icon={LibraryBig}
      look={look}
      size={size}
      onClick={() => openLibrary(shell, gateway)}
    />
  )
}

type KindFilter = LibraryKind | 'all'

function LibraryView({ gateway, close }: { gateway: GatewayModel; close: () => void }) {
  useModel(gateway)
  const navigation = useShellNavigation()
  const [kind, setKind] = useState<KindFilter>('all')
  const [chat, setChat] = useState<string>('all')
  const [query, setQuery] = useState('')
  const [opening, setOpening] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const held = useLibrary(gateway)
  const searched = useDeferredValue(query)
  const contacts = gateway.sidebarContacts
  const byId = useMemo(() => new Map(contacts.map((contact) => [contact.id, contact])), [contacts])
  // Items in chats not listed, such as a hidden Bot's, aren't shown.
  const listed = useMemo(() => (held ? held.items.filter((item) => byId.has(item.contactId)) : []), [held, byId])
  const shown = useMemo(
    () => listed.filter((item) => (kind === 'all' || item.kind === kind) && (chat === 'all' || item.contactId === chat) && libraryMatches(item, searched)),
    [listed, kind, chat, searched]
  )
  const chats = useMemo(() => {
    const ids = new Set(listed.map((item) => item.contactId))
    return contacts.filter((contact) => ids.has(contact.id)).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
  }, [listed, contacts])
  const note = held ? libraryNote(held, chat, byId) : null
  const searchId = useId()

  const showInChat = (item: LibraryItem) => {
    close()
    navigation.openContact(item.contactId, { messageId: item.itemId })
  }
  const fetchFile = async (item: LibraryItem): Promise<Blob> => {
    const contact = byId.get(item.contactId)
    return loadFile({ gatewayId: gateway.id, file: { name: item.title, path: item.address }, profile: item.profile, sessionId: contact?.chatId ?? null, isDemo: gateway.isDemo })
  }
  /** Brings the file down, then hands it on. One at a time: another replaces it. */
  const withFile = (item: LibraryItem, use: (blob: Blob) => void, failed?: () => void) => {
    setProblem(null)
    setOpening(item.id)
    fetchFile(item).then(
      (blob) => {
        setOpening((current) => (current === item.id ? null : current))
        use(blob)
      },
      (error: unknown) => {
        setOpening((current) => (current === item.id ? null : current))
        failed?.()
        setProblem(`Couldn’t open ${item.title}: ${describeError(error)}`)
      }
    )
  }
  const open = (item: LibraryItem) => {
    if (item.isWeb) {
      window.open(item.address, '_blank', 'noopener,noreferrer')
      return
    }
    // Opened now, while the click still counts: a tab opened after the download would be blocked.
    const tab = window.open('', '_blank')
    withFile(
      item,
      (blob) => {
        const url = URL.createObjectURL(blob)
        if (tab) tab.location.href = url
        else window.open(url, '_blank')
        setTimeout(() => URL.revokeObjectURL(url), 60_000)
      },
      () => tab?.close()
    )
  }
  const download = (item: LibraryItem) =>
    withFile(item, (blob) => {
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = item.title
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
  const actions = (item: LibraryItem): MenuEntry[] => {
    const entries: MenuEntry[] =
      item.kind === 'link'
        ? [
            { kind: 'item', label: 'Open Link', icon: ArrowUpRight, onSelect: () => open(item) },
            { kind: 'item', label: 'Copy Link', icon: Copy, onSelect: () => void copyText(item.address).then((copied) => copied && announce('Link copied')) }
          ]
        : item.isWeb
          ? [{ kind: 'item', label: 'Open', icon: ArrowUpRight, onSelect: () => open(item) }]
          : [
              { kind: 'item', label: 'Open', icon: ArrowUpRight, onSelect: () => open(item) },
              { kind: 'item', label: 'Download', icon: Download, onSelect: () => download(item) }
            ]
    entries.push({ kind: 'item', label: 'Show in Chat', icon: MessageSquareText, onSelect: () => showInChat(item) })
    return entries
  }

  return (
    <Dialog open onOpenChange={(next) => !next && close()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(600px,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden rounded-card bg-floating p-0 shadow-float sm:max-w-[620px] max-sm:h-[100dvh] max-sm:max-w-none max-sm:rounded-none"
      >
        <header className="flex items-center gap-2 border-b border-border px-4 py-3">
          <DialogTitle className="flex-1 text-[15px] font-semibold text-ink">Library</DialogTitle>
          <DialogDescription className="sr-only">Files, images and links from your chats and rooms</DialogDescription>
          <Button type="button" size="sm" onClick={close}>
            Done
          </Button>
        </header>
        <div className="flex flex-col gap-2 border-b border-border px-4 py-2.5">
          <Input id={searchId} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search names and links" aria-label="Search names and links" />
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup type="single" value={kind} onValueChange={(value) => value && setKind(value as KindFilter)} aria-label="Kind" variant="outline" size="sm">
              <ToggleGroupItem value="all">All</ToggleGroupItem>
              <ToggleGroupItem value="image">Images</ToggleGroupItem>
              <ToggleGroupItem value="file">Files</ToggleGroupItem>
              <ToggleGroupItem value="link">Links</ToggleGroupItem>
            </ToggleGroup>
            <span className="flex-1" />
            <Select value={chat} onValueChange={setChat}>
              <SelectTrigger size="sm" aria-label="Chat" className="max-w-[220px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Chats</SelectItem>
                {chats.map((contact) => (
                  <SelectItem key={contact.id} value={contact.id}>
                    {contact.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
          {note && <p className="px-4 pt-3 text-[12.5px] text-secondary-ink">{note}</p>}
          {!held ? (
            <div role="status" aria-label="Loading the library" className="flex justify-center py-10">
              <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
            </div>
          ) : shown.length === 0 ? (
            <Empty listed={listed.length > 0} searching={searched.trim() !== ''} query={searched} />
          ) : (
            <ul aria-label="Files, images and links" className="flex flex-col py-1.5">
              {shown.map((item) => {
                const contact = byId.get(item.contactId)
                if (!contact) return null
                return <Row key={item.id} gateway={gateway} item={item} chat={contact} opening={opening === item.id} actions={actions(item)} onOpen={() => open(item)} />
              })}
            </ul>
          )}
        </div>
        {problem && (
          <div role="alert" className="flex items-center gap-2 border-t border-border px-4 py-2 text-[12.5px] text-ink">
            <span className="flex-1">{problem}</span>
            <IconButton label="Dismiss" icon={X} size={24} onClick={() => setProblem(null)} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

/**
 * The Library's contents, read again when the chats change: after a pause, as a reply changes them
 * many times a second. The first read doesn't wait. Chats and rooms don't tell the gateway when
 * they change, so each is followed here, and only a change of `libraryRevision` counts.
 */
function useLibrary(gateway: GatewayModel): LibraryContents | null {
  const [revision, setRevision] = useState(() => libraryRevision(gateway))
  const [held, setHeld] = useState<LibraryContents | null>(null)
  const built = held !== null
  useEffect(() => {
    const check = () => setRevision(libraryRevision(gateway))
    let stops: (() => void)[] = []
    const follow = () => {
      for (const stop of stops) stop()
      stops = [...gateway.threads.values(), ...gateway.rooms.values()].map((thread) => thread.subscribe(check))
    }
    follow()
    const stopGateway = gateway.subscribe(() => {
      follow()
      check()
    })
    return () => {
      stopGateway()
      for (const stop of stops) stop()
    }
  }, [gateway])
  useEffect(() => {
    const timer = setTimeout(() => setHeld(libraryContents(gateway)), built ? 400 : 0)
    return () => clearTimeout(timer)
    // `built` only decides the wait; a change of it alone needn't read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gateway, revision])
  return held
}

/** What isn't here: everything older while offline, or the chats not loaded in full. */
function libraryNote(contents: LibraryContents, chat: string, names: Map<string, Contact>): string | null {
  const here = isDesktop ? 'on this Mac' : 'in this browser'
  if (contents.isOffline) return `Not connected, so this shows only what’s ${here}. Older files and links come back when you’re online.`
  const partial = contents.partial.filter((id) => chat === 'all' || id === chat).flatMap((id) => names.get(id)?.name ?? [])
  if (partial.length === 0) return null
  const list = new Intl.ListFormat(undefined, { type: 'conjunction' }).format(partial)
  return `Older messages in ${list} aren’t loaded ${here} yet, so their older files and links aren’t here.`
}

function Empty({ listed, searching, query }: { listed: boolean; searching: boolean; query: string }) {
  const [title, text] = !listed
    ? ['Nothing Here Yet', 'Files, images and links from your chats and rooms show here.']
    : searching
      ? [`No Results for “${query.trim()}”`, 'Check the spelling or try a new search.']
      : ['No Matches', 'Nothing here matches. Choose All or All Chats to see more.']
  return (
    <div role="status" className="flex flex-col items-center gap-1.5 px-8 py-14 text-center">
      <LibraryBig className="mb-1 size-7 text-secondary-ink" aria-hidden="true" />
      <p className="text-[15px] font-semibold text-ink">{title}</p>
      <p className="text-[13px] text-secondary-ink">{text}</p>
    </div>
  )
}

/** One item: a picture or an icon, its name, and where and when it was sent. Click opens it; right-click or ⋯ has the rest. */
function Row({ gateway, item, chat, opening, actions, onOpen }: { gateway: GatewayModel; item: LibraryItem; chat: Contact; opening: boolean; actions: MenuEntry[]; onOpen: () => void }) {
  const detail = rowDetail(item, chat)
  const kindWord = item.kind === 'image' ? 'Image' : item.kind === 'file' ? 'File' : 'Link'
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <li className="group flex items-center gap-1 px-2">
          <button
            type="button"
            onClick={onOpen}
            aria-label={`${kindWord}, ${item.title}, ${detail}`}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[10px] px-2 py-1.5 text-left outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Thumbnail gateway={gateway} item={item} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[14px] font-medium text-ink">{item.title}</span>
              <span className="truncate text-[12.5px] text-secondary-ink">{detail}</span>
            </span>
            {opening && <LoaderCircle role="status" aria-label="Opening" className="size-4 shrink-0 animate-spin text-secondary-ink" />}
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`More for ${item.title}`}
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
function rowDetail(item: LibraryItem, chat: Contact): string {
  const parts: string[] = []
  const host = libraryHost(item)
  if (host && item.title !== item.address) parts.push(host)
  parts.push(chat.name)
  // Who sent it, where the chat's name doesn't say: you, or a room's member.
  if (item.author.kind === 'you') parts.push('You')
  else if (item.author.kind === 'member') parts.push(item.author.name)
  if (item.date !== null) parts.push(stamp(item.date))
  return parts.join(' · ')
}

/** A small picture of an image on the gateway, or an icon for what it is. */
function Thumbnail({ gateway, item }: { gateway: GatewayModel; item: LibraryItem }) {
  const source = useMemo<MediaSource>(
    () => ({ gatewayId: gateway.id, profile: item.profile, sessionId: null, isDemo: gateway.isDemo, openFile: () => undefined, isOnline: gateway.linkState.isOnline }),
    [gateway.id, gateway.isDemo, gateway.linkState.isOnline, item.profile]
  )
  return (
    <span aria-hidden="true" className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-[8px] border border-border bg-selection text-secondary-ink">
      {item.kind === 'image' && !item.isWeb ? (
        <MediaContext.Provider value={source}>
          <Picture path={item.address} fallback={<KindIcon item={item} />} />
        </MediaContext.Provider>
      ) : (
        <KindIcon item={item} />
      )}
    </span>
  )
}

function Picture({ path, fallback }: { path: string; fallback: ReactNode }) {
  const { phase } = useGatewayFile(path)
  return phase.kind === 'ready' ? <img src={phase.url} alt="" className="size-full object-cover" /> : <>{fallback}</>
}

function KindIcon({ item }: { item: LibraryItem }) {
  const Icon = item.kind === 'link' ? LinkIcon : item.kind === 'image' ? ImageIcon : /\.(mp3|m4a|wav|ogg|opus|flac|aac)$/i.test(item.title) ? FileAudio : /\.(mp4|mov|webm|mkv|m4v)$/i.test(item.title) ? FileVideo : File
  return <Icon className="size-4" />
}
