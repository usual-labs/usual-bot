/**
 * What waits to go, at the end of the chat instead of above its message box (Settings › Labs): outlined, not
 * filled, as nothing there has been said yet. Each has Edit, Send Now and Remove under it.
 */
import { ArrowUp, CirclePause, Clock, Paperclip, Pencil, X } from 'lucide-react'
import { useState } from 'react'
import { queuedLabel, queuedRowState, RowButton } from '@/features/composer/QueuedMessages'
import { firstQueued, type QueueGroup, queueGroups } from '@/features/composer/queueGroups'
import { PlainText } from '@/features/thread/MessageText'
import { cn } from '@/lib/utils'
import { refName } from '@/model/chat/attachment'
import type { ChatThread } from '@/model/chat/ChatThread'
import { shownFileName } from '@/model/chat/pastedText'
import { isSendingQueued, queuedFiles, type QueuedMessage } from '@/model/chat/queuedMessage'

const textButton = 'rounded-md px-1 text-[12px] font-medium text-ink outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-40 disabled:no-underline'

export function QueuedBubbles({ thread }: { thread: ChatThread }) {
  return (
    <div data-slot="queued" className="flex flex-col gap-3">
      {queueGroups(thread).map((group) => (
        <Group key={group.key} thread={thread} group={group} />
      ))}
    </div>
  )
}

function Group({ thread, group: { title, why, isPaused, messages } }: { thread: ChatThread; group: QueueGroup }) {
  const [showsAll, setShowsAll] = useState(false)
  const Icon = isPaused ? CirclePause : Clock
  const more = messages.length - firstQueued
  return (
    <section aria-label="Queued messages" className="flex flex-col items-end gap-1.5">
      <h3 className="flex max-w-full items-center gap-1.5 text-[12px] select-none">
        <Icon className="size-3.5 shrink-0 text-secondary-ink" aria-hidden="true" />
        <span className="shrink-0 font-medium text-ink">{title}</span>
        <span className="truncate text-secondary-ink">{why}</span>
        {isPaused && (
          <button type="button" disabled={!thread.canSend} onClick={() => thread.resumeQueue()} aria-label="Resume the queued messages" aria-description="Sends them in this order" className={textButton}>
            Resume
          </button>
        )}
      </h3>
      {(showsAll ? messages : messages.slice(0, firstQueued)).map((message) => (
        <Bubble key={message.id} thread={thread} message={message} />
      ))}
      {more > 0 && (
        <button type="button" aria-expanded={showsAll} onClick={() => setShowsAll(!showsAll)} className={textButton}>
          {showsAll ? 'Show Less' : `Show ${more} More`}
        </button>
      )}
    </section>
  )
}

function Bubble({ thread, message }: { thread: ChatThread; message: QueuedMessage }) {
  const can = queuedRowState(thread, message)
  const files = queuedFiles(message).map((ref) => shownFileName(refName(ref)))
  return (
    <div className="flex max-w-(--bubble-max) min-w-0 flex-col items-end">
      <div role="article" aria-label={message.isFromWidget ? 'Queued from a widget' : queuedLabel(message)} className={cn('message-text flex max-w-full flex-col gap-1 rounded-[18px] border-[1.5px] border-dashed border-secondary-ink/60 px-3 py-2 text-ink select-text phone:px-3.5', isSendingQueued(message) && 'text-secondary-ink')} style={{ overflowWrap: 'anywhere' }}>
        {message.isFromWidget ? (
          // What a widget asks is for the Bot, as when it's sent at once: only taking it back is yours.
          <span className="text-secondary-ink italic">From a widget</span>
        ) : (
          <>
            {message.text !== '' && <PlainText text={message.text} />}
            {files.map((name) => (
              <span key={name} className="flex min-w-0 items-center gap-1 text-[12px] text-secondary-ink">
                <Paperclip className="size-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{name}</span>
              </span>
            ))}
          </>
        )}
      </div>
      <div className="flex">
        {!message.isFromWidget && (
          <>
            <RowButton icon={Pencil} label="Edit" hint={can.editHint} disabled={!can.canEdit} onClick={() => thread.editQueued(message)} />
            <RowButton icon={ArrowUp} label="Send Now" hint={can.sendNowHint} disabled={!can.canSendNow} off={can.sendNowOff} onClick={() => thread.sendNow(message)} />
          </>
        )}
        <RowButton icon={X} label="Remove" hint="Takes it out of the queue" disabled={!can.canRemove} onClick={() => thread.removeQueued(message)} />
      </div>
    </div>
  )
}
