/**
 * A Bot's conversation and, under it, the message box (`Composer`). The shell gives it the chat's header,
 * which floats over the conversation on a wide page. It's mounted once per open chat (`key` is the contact),
 * so each chat has its own scroll and its own rows.
 *
 * A file a message names opens in the side pane, and over the whole page on the phone's layout.
 */
import { LoaderCircle } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Composer } from '@/features/composer/Composer'
import { composerFrameRoom } from '@/features/composer/ComposerBars'
import { FileViewer } from '@/features/files/FileViewer'
import { useShellNavigation } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { fileIn, type ShownFile, tabKey } from '@/model/pane/tabs'
import { useGateway, useThread } from '@/model/react'
import { useShortcut } from '@/features/shell/useShortcuts'
import { ChatFindingBars } from '@/features/thread/ChatFindBars'
import { ChatFinder, ChatFinderContext } from '@/features/thread/chatFinder'
import { ArtifactsIn } from '@/features/artifacts/ArtifactCard'
import { Conversation } from '@/features/thread/Conversation'
import { cn } from '@/lib/utils'
import { roomIdOf } from '@/model/rooms/room'
import '@/features/thread/ChatCardBars'
import '@/features/thread/SideCards'
import '@/features/thread/thread.css'

export function ThreadPane({ gatewayId, contactId, header }: { gatewayId: string; contactId: string; header?: ReactNode }) {
  const gateway = useGateway(gatewayId)
  const thread = useThread(contactId)
  const contact = gateway?.contact(contactId) ?? null
  if (!gateway || !contact) return null
  return (
    <ConversationFrame gatewayId={gatewayId} contactId={contactId} header={header}>
      {(openFile) => {
        if (!thread) return <Centred>No messages yet</Centred>
        if (thread.phase === 'loading') {
          return (
            <Centred>
              <LoaderCircle role="status" aria-label={`Loading ${contact.name}’s chat`} className="size-4 animate-spin text-secondary-ink" />
              <SlowLoadingNote name={contact.name} since={thread.loadingSince} />
            </Centred>
          )
        }
        if (thread.phase === 'failed') return <LoadFailed text={thread.failure ?? `${contact.name}’s chat didn’t load.`} onRetry={() => thread.open()} />
        return (
          <ArtifactsIn gateway={gateway} contact={contact}>
            <Conversation gateway={gateway} contact={contact} thread={thread} openFile={openFile} />
          </ArtifactsIn>
        )
      }}
    </ConversationFrame>
  )
}

/** A chat's or room's conversation over its message box. On the phone's layout a file a message names covers the page. */
export function ConversationFrame({ gatewayId, contactId, header, children }: { gatewayId: string; contactId: string; header?: ReactNode; children: (openFile: (file: ShownFile) => void) => ReactNode }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const [file, setFile] = useState<ShownFile | null>(null)
  const gateway = useGateway(gatewayId)
  const contact = gateway?.contact(contactId) ?? null
  const finder = useFinderShortcuts()

  const openFile = (next: ShownFile) => {
    const shown = contact ? fileIn(contact, next) : next
    if (shell.isPhone) setFile(shown)
    else navigation.openTab(shown)
  }

  return (
    <div data-edges data-chat={contactId} className={cn('relative flex h-full min-h-0 flex-col', composerFrameRoom(shell.isPhone))}>
      {header}
      <div className="relative min-h-0 flex-1">
        <ChatFinderContext.Provider value={finder}>
          {children(openFile)}
          {gateway && <ChatFindingBars gateway={gateway} contactId={contactId} isRoom={roomIdOf(contactId) !== null} />}
        </ChatFinderContext.Provider>
      </div>
      <Composer gatewayId={gatewayId} contactId={contactId} />
      {shell.isPhone && file && (
        <div className="push-in fixed inset-0 z-40 bg-pane pt-[env(safe-area-inset-top)]">
          <div className="desktop-lights-below h-full">
            <FileViewer key={tabKey(file)} gatewayId={gatewayId} contactId={contactId} file={file} onClose={() => setFile(null)} />
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * This pane's finder, and its keys: Find (⌥⌘F; ⌘F is the browser's) and your previous and next message (⌥⇧↑
 * and ⌥⇧↓; ⌥↑ and ⌥↓ go from chat to chat on the web). With a draft in the box, those two move through it
 * as they always do.
 */
function useFinderShortcuts(): ChatFinder {
  const [finder] = useState(() => new ChatFinder())
  useEffect(() => () => finder.dispose(), [finder])
  useShortcut('findInChat', () => finder.open())
  const yours = (by: number) => (event: KeyboardEvent) => {
    const target = event.target
    if ((target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) && target.value !== '') return false
    finder.stepYours(by)
  }
  useShortcut('previousOfYours', yours(-1))
  useShortcut('nextOfYours', yours(1))
  return finder
}

/** Why a conversation didn't load, and Try Again. */
export function LoadFailed({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <Centred>
      <p className="text-center">{text}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        Try Again
      </Button>
    </Centred>
  )
}

export function Centred({ children }: { children: ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center gap-2.5 px-8 text-[13px] text-secondary-ink">{children}</div>
}

/** After ten seconds of loading, says the wait is the network's. */
export function SlowLoadingNote({ name, since, delay = 10_000 }: { name: string; since: number | null; delay?: number }) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    setShown(false)
    if (since === null) return
    const timer = setTimeout(() => setShown(true), Math.max(0, since + delay - Date.now()))
    return () => clearTimeout(timer)
  }, [since, delay])
  if (!shown) return null
  return (
    <p role="status" className="max-w-sm pt-1 text-center text-[13px] text-secondary-ink">
      {name}’s chat is still loading. The network is slow.
    </p>
  )
}
