/** A side chat in its tab: its name and Add to Main Chat, over the same conversation and message box as the main chat's. */
import { LoaderCircle } from 'lucide-react'
import { useEffect } from 'react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { composerState } from '@/features/composer/composerState'
import { sideChatFailed } from '@/features/sideChats/startSideChat'
import { stamp } from '@/features/sidebar/speech'
import { Centred, ThreadPane } from '@/features/thread/ThreadPane'
import { isOwnWindow } from '@/lib/ownWindow'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { panesOf } from '@/model/pane/panes'
import { tabKey } from '@/model/pane/tabs'
import { useThread } from '@/model/react'
import { shownName } from '@/model/sideChats/sideChat'

export function SideChatTab({ gateway, contact, id }: { gateway: GatewayModel; contact: Contact; id: string }) {
  const sideChats = useModel(gateway.sideChats)
  const chat = sideChats.get(id)
  const isThere = chat !== null
  const thread = useThread(id)

  useEffect(() => {
    if (!isThere) return
    sideChats.show(id, true)
    return () => sideChats.show(id, false)
  }, [sideChats, id, isThere])
  useEffect(() => {
    if (isThere && !isOwnWindow() && panesOf(gateway).takeAsked(contact.id, tabKey({ kind: 'sideChat', id }))) composerState(gateway.id, id).requestFocus()
  }, [gateway, contact.id, id, isThere])

  if (!chat) return <Centred>This side chat was deleted.</Centred>
  const isAdding = sideChats.isAdding(id)
  const isEmpty = !thread || thread.state.items.length === 0
  const isReady = !isEmpty && thread.canSend && !thread.state.isRunning
  const add = () =>
    void sideChats.addToMain(id).then((added) => {
      if (added) announce('Added to the main chat')
    }, sideChatFailed('Couldn’t add it to the main chat'))
  return (
    <section aria-label={`Side chat: ${shownName(chat)}`} data-chat-area="" className="flex h-full min-h-0 flex-col bg-pane">
      <header className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-2.5">
        <div className="min-w-0 flex-1">
          <h2 className="m-0 truncate text-[14px] font-semibold text-ink">{shownName(chat)}</h2>
          <p className="m-0 truncate text-[12px] text-secondary-ink">
            {/* One or the other: the line is short, and the date is in the chat below. */}
            {chat.addedAt === undefined ? `Side chat, started ${stamp(chat.startedAt)}` : 'Side chat, added to the main chat'}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" className="shrink-0 rounded-full" disabled={isAdding || !isReady} title={`${contact.name} sums it up, and that goes to the main chat as your message`} onClick={add}>
          {isAdding && <LoaderCircle aria-hidden="true" className="animate-spin" />}
          {isAdding ? 'Adding…' : 'Add to Main Chat'}
        </Button>
      </header>
      <div className="min-h-0 flex-1">{thread && <ThreadPane gatewayId={gateway.id} contactId={id} />}</div>
    </section>
  )
}
