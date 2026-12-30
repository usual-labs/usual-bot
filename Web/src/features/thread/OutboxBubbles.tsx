/**
 * The messages you wrote while the chat couldn't reach the gateway, at the end of the chat in the
 * order they'll go. Each says whether it waits, is on its way, or wasn't sent. One that wasn't has
 * Retry, Edit and Delete under it; one still waiting has Edit and Delete in its menu (right-click,
 * or a long press on a phone).
 */
import { ArrowUp, CircleAlert, CirclePause, Clock, LoaderCircle, Pencil, RotateCw, Trash2 } from 'lucide-react'
import type { MenuEntry } from '@/components/menu'
import { ChatContextMenu } from '@/features/sidebar/ChatMenu'
import { PlainText } from '@/features/thread/MessageText'
import { outboxWords } from '@/features/thread/outboxWords'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import { canChangeUnsent, type OutboxStatus } from '@/model/chat/threadOutbox'
import { useLabs } from '@/model/settings/labs'
import { cn } from '@/lib/utils'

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
  const { clearBox } = useLabs()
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
          // Not sent yet: paler than what has gone, or outlined as the queue is where that's in the chat.
          className={cn('message-text rounded-[18px] px-3 select-text phone:px-3.5', clearBox && !notSent ? 'border-[1.5px] border-dashed border-secondary-ink/60 py-2 text-ink' : 'bg-user-bubble py-[9px] text-user-bubble-ink', !clearBox && !notSent && 'opacity-60')}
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
          <Action label="Retry" hint="Sends it again, first" onClick={() => thread.retryUnsent(message)} />
          <Action label="Edit" hint="Moves it to the message box" onClick={() => thread.editUnsent(message)} />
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
        {thread.canRetryUnsent(message) && <Action label="Send" hint="Sends the queued messages now, in order" onClick={() => thread.retryUnsent(message)} />}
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
      className="rounded-md px-0.5 text-[12px] font-semibold text-ink outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {label}
    </button>
  )
}
