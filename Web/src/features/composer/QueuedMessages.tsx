/**
 * The messages waiting above the message box, in the order they'll go: held ones first (Stop took
 * them back, or the gateway holds them for it, and they wait for Resume), then the ones the gateway
 * sends when the reply ends. Each can be edited (back into the box, files too), sent now or removed.
 * Files can't steer a reply, so a message with files is sent now only when nothing runs.
 */
import { ArrowUp, Paperclip, Pencil, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { readPagePrompt } from '@/model/artifacts/pagePrompt'
import { promptWords } from '@/model/artifacts/words'
import type { ChatThread } from '@/model/chat/ChatThread'
import { refName } from '@/model/chat/attachment'
import { shownFileName } from '@/model/chat/pastedText'
import { canEditQueued, isSendingQueued, queuedFiles, type QueuedMessage } from '@/model/chat/queuedMessage'

const andList = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })

/** What each row's buttons can do now, and what they say about it. Kept apart so it can be tested. */
export function queuedRowState(
  thread: { canSend: boolean; state: { isRunning: boolean }; canSendNow(message: QueuedMessage): boolean; isHeldByStop(message: QueuedMessage): boolean },
  message: QueuedMessage
) {
  // A held message stays yours offline; one on the gateway needs the gateway.
  const ready = !isSendingQueued(message) && (message.isHeld || thread.canSend)
  const files = queuedFiles(message)
  return {
    ready,
    canEdit: ready && canEditQueued(message),
    canSendNow: ready && thread.canSendNow(message),
    canRemove: ready,
    editHint: canEditQueued(message) ? 'Moves it to the message box' : `Can’t edit: its files are from before Usual Bot last opened`,
    sendNowOff: ready ? sendNowOff(thread, message) : null,
    sendNowHint: thread.isHeldByStop(message)
      ? 'Resume sends them in order'
      : !thread.state.isRunning
        ? 'Sends it as your next message'
        : files.length === 0
          ? 'Steers the reply that’s running'
          : 'A running reply can’t take files'
  }
}

/** Why Send Now is off, for its tooltip: nothing on the screen says it. `null` when it works. */
export function sendNowOff(thread: { state: { isRunning: boolean }; isHeldByStop(message: QueuedMessage): boolean }, message: QueuedMessage): string | null {
  if (thread.isHeldByStop(message)) return 'Resume or your next message sends them, in order.'
  if (queuedFiles(message).length > 0 && thread.state.isRunning) return 'Sends when the reply ends. A running reply can’t take files.'
  return null
}

/** The queued message as a screen reader says it. */
export function queuedLabel(message: QueuedMessage): string {
  const files = andList.format(queuedFiles(message).map((ref) => shownFileName(refName(ref))))
  const text = message.text === '' ? files : files === '' ? message.text : `${message.text}, with ${files}`
  return `Queued message: ${text}`
}

/** Who asks, for one a page sent rather than you: a widget, or an artifact with its words. `null` for yours. It's for the Bot, as when it's sent at once: only taking it back is yours. */
export function queuedFrom({ isFromWidget, text }: QueuedMessage): string | null {
  if (!isFromWidget) return null
  const page = readPagePrompt(text)
  return page ? promptWords.line(page.name, page.text) : 'From a widget'
}

/** The same as a screen reader says it. */
export const queuedFromLabel = (from: string) => `Queued f${from.slice(1)}`

export function QueuedMessages({ thread }: { thread: ChatThread }) {
  // What you wrote offline shows in the chat instead (`OutboxBubbles`).
  const queued = thread.queuedOnGateway
  const held = queued.filter((item) => item.isHeld)
  // Hermes 1.0 holds its own queue on Stop; your next message lets it go, behind them.
  const heldByStop = queued.filter((item) => thread.isHeldByStop(item))
  const waiting = queued.filter((item) => !item.isHeld && !thread.isHeldByStop(item))
  const resume = (
    <button
      type="button"
      disabled={!thread.canSend}
      onClick={() => thread.resumeQueue()}
      aria-label="Resume the queued messages"
      aria-description="Sends them in this order"
      className="mr-2 rounded-md px-1 text-[12px] font-semibold text-ink outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-40 disabled:no-underline"
    >
      Resume
    </button>
  )
  return (
    <section aria-label="Queued messages" className="flex flex-col gap-1.5 rounded-[18px] border border-border bg-floating py-2 pr-1.5 pl-3.5 shadow-float">
      {heldByStop.length > 0 && (
        <>
          <div className="flex items-center gap-2">
            <Heading>Queued. These go with your next message.</Heading>
            {resume}
          </div>
          <Rows thread={thread} messages={heldByStop} />
        </>
      )}
      {held.length > 0 && (
        <>
          <div className="flex items-center gap-2">
            <Heading>Queued until you resume.</Heading>
            {/* One Resume sends both lists. */}
            {heldByStop.length === 0 && resume}
          </div>
          <Rows thread={thread} messages={held} />
        </>
      )}
      {waiting.length > 0 && (
        <>
          <Heading>Queued. Each sends when the reply before it ends.</Heading>
          <Rows thread={thread} messages={waiting} />
        </>
      )}
    </section>
  )
}

function Heading({ children }: { children: string }) {
  return (
    <h3 role="heading" aria-level={3} className="flex-1 text-[12px] font-semibold text-secondary-ink">
      {children}
    </h3>
  )
}

/** Past four they scroll, so a long queue doesn't push the chat off a phone. */
function Rows({ thread, messages }: { thread: ChatThread; messages: QueuedMessage[] }) {
  return (
    <ul className="thin-scroll flex max-h-[136px] flex-col gap-0.5 overflow-y-auto">
      {messages.map((message) => (
        <Row key={message.id} thread={thread} message={message} />
      ))}
    </ul>
  )
}

function Row({ thread, message }: { thread: ChatThread; message: QueuedMessage }) {
  const state = queuedRowState(thread, message)
  const files = andList.format(queuedFiles(message).map((ref) => shownFileName(refName(ref))))
  const sending = isSendingQueued(message)
  const from = queuedFrom(message)
  return (
    <li className="flex items-center gap-0.5">
      {from ? (
        <span className="line-clamp-2 min-w-0 flex-1 text-[13px] text-secondary-ink italic" aria-label={queuedFromLabel(from)}>
          {from}
        </span>
      ) : (
        <>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5" aria-label={queuedLabel(message)}>
            {message.text !== '' && <span className={`line-clamp-2 text-[13px] ${sending ? 'text-secondary-ink' : 'text-ink'}`}>{message.text}</span>}
            {files !== '' && (
              <span className="flex min-w-0 items-center gap-1 text-[12px] text-secondary-ink">
                <Paperclip className="size-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{files}</span>
              </span>
            )}
          </span>
          <RowButton icon={Pencil} label="Edit" hint={state.editHint} disabled={!state.canEdit} onClick={() => thread.editQueued(message)} />
          <RowButton icon={ArrowUp} label="Send Now" hint={state.sendNowHint} disabled={!state.canSendNow} off={state.sendNowOff} onClick={() => thread.sendNow(message)} />
        </>
      )}
      <RowButton icon={X} label="Remove" hint="Takes it out of the queue" disabled={!state.canRemove} onClick={() => thread.removeQueued(message)} />
    </li>
  )
}

/** `off`: why it can't be pressed, which its tooltip says; the button then stays reachable for it. */
export function RowButton({ icon: Icon, label, hint, disabled, off = null, onClick }: { icon: LucideIcon; label: string; hint: string; disabled: boolean; off?: string | null; onClick: () => void }) {
  const says = disabled ? off : null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-description={hint}
          disabled={disabled && !says}
          aria-disabled={says ? true : undefined}
          onClick={says ? undefined : onClick}
          className="grid size-[26px] shrink-0 place-items-center rounded-full text-secondary-ink outline-none hover-fill hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-40 aria-disabled:opacity-40"
        >
          <Icon className="size-3" strokeWidth={2.5} aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{says ?? label}</TooltipContent>
    </Tooltip>
  )
}
