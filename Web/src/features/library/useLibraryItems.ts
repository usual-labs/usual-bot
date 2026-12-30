/**
 * What can be done with an item of the Library or of a chat's Space: opened, looked at, saved, or shown in its
 * chat. A file comes down from the gateway first, one at a time, and `problem` says when it didn't.
 */
import { ArrowUpRight, Copy, Download, Eye, MessageSquareText, Share } from 'lucide-react'
import { useRef, useState } from 'react'
import { announce } from '@/components/announce'
import type { MenuEntry } from '@/components/menu'
import { canShareLink, hasQuickLook, openInApp, opensInApp, quickLook, saveAsLabel, saveFile, shareLink } from '@/features/files/fileActions'
import { loadFile } from '@/features/files/fileSource'
import { copyText } from '@/features/shell/chatLinks'
import { describeError } from '@/gateway/errors'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { LibraryItem } from '@/model/library/library'
import { opensFiles, roomFileData } from '@/model/rooms/roomFiles'

export interface LibraryItemActions {
  /** The item whose file is on its way. */
  opening: string | null
  problem: string | null
  dismissProblem: () => void
  /** In the file's own app; a link in the browser. */
  open: (item: LibraryItem) => void
  /** In Quick Look, in the desktop app. */
  look: ((item: LibraryItem) => void) | null
  /** Its menu. `opens` stands in for Open, with what else opens it. */
  actions: (item: LibraryItem, opens?: MenuEntry[]) => MenuEntry[]
}

export function useLibraryItems(gateway: GatewayModel, showInChat: (item: LibraryItem) => void): LibraryItemActions {
  const [opening, setOpening] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const turns = useRef(0)

  const fetchFile = async (item: LibraryItem): Promise<Blob> => {
    if (item.roomFile) {
      const room = gateway.room(item.contactId)
      if (!room || !opensFiles(room)) throw new Error('This gateway can’t send files back.')
      return roomFileData(room, item.roomFile)
    }
    const sessionId = gateway.contact(item.contactId)?.chatId ?? null
    return loadFile({ gatewayId: gateway.id, file: { name: item.title, path: item.address }, profile: item.profile, sessionId, isDemo: gateway.isDemo })
  }
  /** Brings the file down, then hands it on. One at a time: another replaces it. */
  const withFile = (item: LibraryItem, use: (blob: Blob) => void, failed?: () => void) => {
    const turn = ++turns.current
    setProblem(null)
    setOpening(item.id)
    fetchFile(item).then(
      (blob) => {
        if (turn !== turns.current) return failed?.()
        setOpening(null)
        use(blob)
      },
      (error: unknown) => {
        failed?.()
        if (turn !== turns.current) return
        setOpening(null)
        setProblem(`Couldn’t open ${item.title}: ${describeError(error)}`)
      }
    )
  }
  const open = (item: LibraryItem) => {
    if (item.isWeb) {
      window.open(item.address, '_blank', 'noopener,noreferrer')
      return
    }
    if (opensInApp) return withFile(item, (blob) => void openInApp(blob, item.title))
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
  const look = hasQuickLook ? (item: LibraryItem) => (item.isWeb ? open(item) : withFile(item, (blob) => void quickLook(blob, item.title))) : null
  const actions = (item: LibraryItem, opens?: MenuEntry[]): MenuEntry[] => {
    const entries: MenuEntry[] =
      item.kind === 'link'
        ? [
            { kind: 'item', label: 'Open Link', icon: ArrowUpRight, onSelect: () => open(item) },
            { kind: 'item', label: 'Copy Link', icon: Copy, onSelect: () => void copyText(item.address).then((copied) => copied && announce('Link copied')) },
            ...(canShareLink ? [{ kind: 'item', label: 'Share', icon: Share, onSelect: () => shareLink(item.address) } satisfies MenuEntry] : [])
          ]
        : item.isWeb
          ? [{ kind: 'item', label: 'Open', icon: ArrowUpRight, onSelect: () => open(item) }]
          : [
              ...(opens ?? [{ kind: 'item', label: 'Open', icon: ArrowUpRight, onSelect: () => open(item) } satisfies MenuEntry]),
              ...(look ? [{ kind: 'item', label: 'Quick Look', icon: Eye, onSelect: () => look(item) } satisfies MenuEntry] : []),
              { kind: 'item', label: saveAsLabel, icon: Download, onSelect: () => withFile(item, (blob) => saveFile(blob, item.title)) }
            ]
    entries.push({ kind: 'item', label: 'Show in Chat', icon: MessageSquareText, onSelect: () => showInChat(item) })
    return entries
  }
  return { opening, problem, dismissProblem: () => setProblem(null), open, look, actions }
}
