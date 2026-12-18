/**
 * Port of UsualUI/Routines/InboxView.swift: the Inbox on the Routines page, every Bot's routine
 * results filed there, newest first and unread in bold; one result in full in a sheet, with a reply
 * that carries the run on as a chat with its Bot; and the unread count on the Routines buttons.
 */
import { ArrowUp, Ellipsis, Mail, MailOpen } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { Contact } from '@/model/contact'
import { useModel } from '@/model/observable'
import { type InboxResult, resultId, resultLine, type RoutineInbox } from '@/model/routines/inbox'
import type { InboxChat } from '@/model/routines/inboxChat'
import { dateAndTime, ProfileLoading, ProfileNote, ProfileSection, relativeTime } from '@/features/profile/ProfileParts'
import { SheetForm } from '@/features/profile/SheetForm'
import { ItemView } from '@/features/thread/ItemView'
import { cn } from '@/lib/utils'

export function InboxList({ inbox: shared, contactOf, open, online }: { inbox: RoutineInbox; contactOf: (profile: string) => Contact | undefined; open: (result: InboxResult) => void; online: boolean }) {
  const inbox = useModel(shared)
  return (
    <ProfileSection footer="Routines set to send results to the Inbox file them here.">
      {inbox.results.length === 0 &&
        (inbox.phase === 'loading' && online ? (
          <ProfileLoading label="Loading the Inbox" />
        ) : (
          <ProfileNote>{inbox.phase === 'failed' ? inbox.failure : 'No results yet.'}</ProfileNote>
        ))}
      {inbox.results.map((result) => (
        <InboxRow key={resultId(result)} result={result} contact={contactOf(result.profile)} open={() => open(result)} mark={() => inbox.mark(result, result.unread)} />
      ))}
    </ProfileSection>
  )
}

/** One result: the routine, its Bot, when it ran and how it went in a line. Unread in bold. */
function InboxRow({ result, contact, open, mark }: { result: InboxResult; contact: Contact | undefined; open: () => void; mark: () => void }) {
  const when = relativeTime(result.delivered, Date.now(), false)
  const line = resultLine(result)
  const markLabel = result.unread ? 'Mark as Read' : 'Mark as Unread'
  const MarkIcon = result.unread ? MailOpen : Mail
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="group flex items-start gap-1 pr-2">
          <button
            type="button"
            onClick={open}
            aria-label={`${result.unread ? 'Unread. ' : ''}${result.routineName}, from ${contact?.name ?? result.profile}, ${when}. ${line}`}
            aria-description="Opens the result"
            className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 py-2.5 pl-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
          >
            <span aria-hidden="true" className={cn('mt-[6px] size-2 shrink-0 rounded-full', result.unread ? 'bg-new-line' : 'bg-transparent')} />
            <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
              <span className="flex items-baseline gap-2">
                <span className={cn('min-w-0 flex-1 truncate text-[14px] text-ink', result.unread && 'font-semibold')}>{result.routineName}</span>
                <span className="shrink-0 text-[12px] text-secondary-ink">{when}</span>
              </span>
              <span className={cn('flex min-w-0 items-center gap-[5px] text-[12.5px]', result.unread ? 'text-ink' : 'text-secondary-ink')}>
                {contact && (
                  <>
                    <AgentAvatar contact={{ ...contact, activity: 'idle' }} size={14} showsStatus={false} />
                    <span className="shrink-0 font-medium">{contact.name}</span>
                  </>
                )}
                <span className="truncate">{line}</span>
              </span>
            </span>
          </button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" variant="ghost" size="icon-xs" className="mt-2 text-secondary-ink" aria-label={markLabel} onClick={mark}>
                <MarkIcon aria-hidden="true" className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{markLabel}</TooltipContent>
          </Tooltip>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="bg-floating shadow-float">
        <ContextMenuItem onSelect={mark}>
          <MarkIcon aria-hidden="true" />
          {markLabel}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** One result in full, and a reply that carries the run on as a chat with its Bot. */
export function InboxResultSheet({ chat: shared, agentName, online, done }: { chat: InboxChat; agentName: string; online: boolean; done: () => void }) {
  const chat = useModel(shared)
  const [reply, setReply] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const items = chat.state.items
  const draft = chat.state.draft
  const running = chat.state.isRunning

  useEffect(() => {
    void shared.load()
  }, [shared])
  // The newest message in view, as the chat keeps it: the sheet's scroller to its end, so the reply bar doesn't cover it.
  useEffect(() => {
    const scroller = end.current?.closest('.overflow-y-auto')
    if (scroller) scroller.scrollTop = scroller.scrollHeight
  }, [items.length, draft, running, chat.phase])

  const canSend = chat.canReply && online && reply.trim() !== ''
  const send = () => {
    if (!canSend) return
    const text = reply
    setReply('')
    void chat.reply(text)
  }
  const prompt = !online ? 'Offline. Reply when the link is back.' : chat.result.running ? 'Still running. Reply when it’s done.' : `Reply to carry this run on with ${agentName}`
  const scope = `inbox:${resultId(chat.result)}`

  return (
    <SheetForm title={chat.result.routineName} action={{ title: 'Done', perform: done, isDefault: reply.trim() === '' }} wide>
      <p className="text-[12.5px] text-secondary-ink">
        {agentName} · {dateAndTime(chat.result.delivered)}
      </p>
      {chat.phase === 'loading' && <ProfileLoading label="Loading the result" />}
      {chat.phase === 'failed' && (
        <div className="flex flex-col items-start gap-2 text-[13px]">
          <p className="text-secondary-ink">{chat.failure}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void chat.load()}>
            Try Again
          </Button>
        </div>
      )}
      {chat.phase === 'ready' && (
        <div className="flex flex-col gap-2">
          {items.map((item) => (
            <ItemView key={item.id} item={item} scope={scope} agentName={agentName} />
          ))}
          {running &&
            (draft === '' ? (
              <p className="flex items-center gap-1.5 text-[13px] text-secondary-ink" role="status">
                <Ellipsis className="size-4" aria-hidden="true" />
                {agentName} is replying…
              </p>
            ) : (
              <ItemView item={streaming(draft)} scope={scope} agentName={agentName} />
            ))}
        </div>
      )}
      <div ref={end} className="sticky -bottom-4 -mx-5 -mb-4 flex flex-col gap-1.5 border-t border-border bg-floating px-5 py-3">
        {chat.problem && <p className="text-[12.5px] text-danger">{chat.problem}</p>}
        <div className="flex items-end gap-2">
          <Textarea
            aria-label="Reply"
            placeholder={prompt}
            value={reply}
            rows={1}
            disabled={!chat.canReply || !online}
            onChange={(event) => setReply(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              send()
            }}
            className="max-h-32 min-h-9 resize-none text-[14px]"
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" size="icon-sm" className="shrink-0 rounded-full" aria-label="Send" disabled={!canSend} onClick={send}>
                <ArrowUp aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Send</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </SheetForm>
  )
}

const streaming = (text: string): TranscriptItem => ({ id: -1, content: { kind: 'assistant', text }, rowId: null, reactions: [], date: null })

/** The Inbox's unread count over a Routines button; nothing when all is read. */
export function InboxBadge({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <span aria-hidden="true" className="pointer-events-none absolute -top-1 -right-1 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-new-line px-1 text-[10px] font-semibold text-on-color tabular-nums">
      {count > 99 ? '99+' : count}
    </span>
  )
}
