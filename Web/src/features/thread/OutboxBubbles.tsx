/**
 * Port of UsualUI/Thread/OutboxBubbles.swift.
 *
 * The messages you wrote while the chat couldn't reach the gateway, at the end of the chat in the
 * order they'll go. Each says whether it waits, is on its way, or wasn't sent. One that wasn't has
 * Retry, Edit and Delete under it; one still waiting has Edit and Delete in its menu (right-click,
 * or a long press on a phone).
 */
import { ArrowUp, CircleAlert, CirclePause, Clock, LoaderCircle, Pencil, RotateCw, Trash2 } from 'lucide-react'
import type { MenuEntry } from '@/components/menu'
import { ChatContextMenu } from '@/features/sidebar/ChatMenu'
import { PlainText } from '@/features/thread/MessageText'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import { canChangeUnsent, type OutboxStatus } from '@/model/chat/threadOutbox'
import { cn } from '@/lib/utils'

/** What a message's status line says, and a screen reader with it. */
export function outboxWords(status: OutboxStatus | null): string {
  switch (status?.kind) {
    case 'waitingForGateway':
      return 'Waiting to send. It goes once you’re connected.'
    case 'waitingBehind':
      return 'Waiting for the message above to send'
    case 'heldByStop':
      return 'Held because you stopped the reply. It goes with your next message.'
    case 'notSent':
      return `Not sent. ${status.reason}`
    default:
      return 'Sending…'
  }
}

export function OutboxBubbles({ thread, messages }: { thread: ChatThread; messages: readonly QueuedMessage[] }) {
  return (
    <div className="flex flex-col items-end gap-2.5">
      {messages.map((message) => (
        <OutboxBubble key={message.id} thread={thread} message={message} />
      ))}
    </div>
  )
}

function OutboxBubble({ thread, message }: { thread: ChatThread; message: QueuedMessage }) {
  const status = thread.outboxStatus(message)
  const notSent = status?.kind === 'notSent'
  const menu = (): MenuEntry[] => {
    if (!canChangeUnsent(message)) return []
    const entries: MenuEntry[] = []
    if (notSent) entries.push({ kind: 'item', label: 'Retry', icon: RotateCw, onSelect: () => thread.retryUnsent(message) })
    else if (thread.canRetryUnsent(message)) entries.push({ kind: 'item', label: 'Send', icon: ArrowUp, onSelect: () => thread.retryUnsent(message) })
    entries.push({ kind: 'item', label: 'Edit', icon: Pencil, onSelect: () => thread.editUnsent(message) })
    entries.push({ kind: 'item', label: 'Delete', icon: Trash2, destructive: true, onSelect: () => thread.deleteUnsent(message) })
    return entries
  }
  return (
    <div className="flex max-w-(--bubble-max) min-w-0 flex-col items-end gap-1">
      <ChatContextMenu entries={menu}>
        <div
          role="article"
          aria-label={`Your message: ${message.text}`}
          aria-description={outboxWords(status)}
          // Not sent yet: paler than what has gone.
          className={cn('message-text rounded-[18px] bg-user-bubble px-3 py-[9px] text-user-bubble-ink select-text max-[699.98px]:px-3.5', !notSent && 'opacity-60')}
          style={{ overflowWrap: 'anywhere' }}
        >
          <PlainText text={message.text} />
        </div>
      </ChatContextMenu>
      <StatusLine thread={thread} message={message} status={status} />
    </div>
  )
}

function StatusLine({ thread, message, status }: { thread: ChatThread; message: QueuedMessage; status: OutboxStatus | null }) {
  if (status?.kind === 'notSent') {
    return (
      <div className="flex flex-col items-end gap-0.5">
        <p className="flex items-baseline gap-1 text-right text-[12px]">
          <CircleAlert className="size-3 shrink-0 translate-y-0.5 text-danger" aria-hidden="true" />
          <span className="font-semibold text-danger">Not sent</span>
          <span className="line-clamp-2 text-secondary-ink">{status.reason}</span>
        </p>
        <div className="flex gap-3.5">
          <Action label="Retry" hint="Sends it again, before the messages after it" onClick={() => thread.retryUnsent(message)} />
          <Action label="Edit" hint="Takes it out and puts it in the message box" onClick={() => thread.editUnsent(message)} />
          <Action label="Delete" hint="Deletes it without sending" onClick={() => thread.deleteUnsent(message)} />
        </div>
      </div>
    )
  }
  if (status?.kind === 'heldByStop') {
    return (
      <div className="flex flex-col items-end gap-0.5">
        <p aria-hidden="true" className="flex items-center gap-1 text-[12px] text-secondary-ink">
          <CirclePause className="size-3 shrink-0" />
          {outboxWords(status)}
        </p>
        {thread.canRetryUnsent(message) && <Action label="Send" hint="Sends the waiting messages now, in order" onClick={() => thread.retryUnsent(message)} />}
      </div>
    )
  }
  return (
    <p aria-hidden="true" className="flex items-center gap-1 text-[12px] text-secondary-ink">
      {status?.kind === 'sending' ? <LoaderCircle className="size-3 shrink-0 animate-spin" /> : <Clock className="size-3 shrink-0" />}
      {outboxWords(status)}
    </p>
  )
}

function Action({ label, hint, onClick }: { label: string; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-description={hint}
      className="cursor-pointer rounded-md px-0.5 text-[12px] font-semibold text-ink outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {label}
    </button>
  )
}
