/**
 * One Inbox result in full, and a reply that carries the run on as a chat with its Bot: beside the list
 * where there's room, and in a sheet over it where there isn't.
 */
import { ArrowUp, Ellipsis } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { dateAndTime, ProfileLoading } from '@/features/profile/ProfileParts'
import { SheetForm } from '@/features/profile/SheetForm'
import { ItemView } from '@/features/thread/ItemView'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { Contact } from '@/model/contact'
import { useModel } from '@/model/observable'
import { resultId, type RoutineInbox } from '@/model/routines/inbox'
import type { InboxChat } from '@/model/routines/inboxChat'

interface ResultProps {
  inbox: RoutineInbox
  chat: InboxChat
  agentName: string
  online: boolean
}

/** What's typed under a result. It's kept with the Inbox, so opening another result or leaving doesn't lose it. */
function useReply({ inbox, chat, online }: ResultProps) {
  const id = resultId(chat.result)
  const [text, setText] = useState(() => inbox.drafts.get(id) ?? '')
  const set = (next: string) => {
    setText(next)
    if (next === '') inbox.drafts.delete(id)
    else inbox.drafts.set(id, next)
  }
  const canSend = chat.canReply && online && text.trim() !== ''
  const send = () => {
    if (!canSend) return
    set('')
    void chat.reply(text)
  }
  return { text, set, canSend, send }
}

/** The result beside the Inbox's list. `openRoutine` is absent for a routine that's gone. */
export function InboxResultPane({ contact, openRoutine, ...props }: ResultProps & { contact: Contact | undefined; openRoutine?: () => void }) {
  const inbox = useModel(props.inbox)
  const chat = useModel(props.chat)
  const reply = useReply(props)
  const { result } = chat
  const listed = inbox.results.find((item) => resultId(item) === resultId(result))
  return (
    <section aria-label={result.routineName} className="flex min-w-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-border px-8 py-3">
        {contact && <AgentAvatar contact={{ ...contact, activity: 'idle' }} size={34} showsStatus={false} />}
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate text-[16px] font-semibold text-ink">{result.routineName}</h2>
          <p className="truncate text-[12.5px] text-secondary-ink">
            {props.agentName} · {dateAndTime(result.delivered)}
          </p>
        </div>
        {listed && (
          <Button type="button" variant="outline" size="sm" onClick={() => inbox.mark(listed, listed.unread)}>
            {listed.unread ? 'Mark as Read' : 'Mark as Unread'}
          </Button>
        )}
        {openRoutine && (
          <Button type="button" variant="outline" size="sm" onClick={openRoutine}>
            Open Routine
          </Button>
        )}
      </div>
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-8 py-5">
        <div className="max-w-(--column-max)">
          <ResultMessages {...props} />
        </div>
      </div>
      <div className="px-8 pt-2 pb-5">
        <div className="max-w-(--column-max)">
          <ReplyBar {...props} reply={reply} />
        </div>
      </div>
    </section>
  )
}

export function InboxResultSheet({ done, ...props }: ResultProps & { done: () => void }) {
  const chat = useModel(props.chat)
  const reply = useReply(props)
  return (
    <SheetForm title={chat.result.routineName} action={{ title: 'Done', perform: done, isDefault: reply.text.trim() === '' }} wide>
      <p className="text-[12.5px] text-secondary-ink">
        {props.agentName} · {dateAndTime(chat.result.delivered)}
      </p>
      <ResultMessages {...props} />
      <div className="sticky -bottom-4 -mx-5 -mb-4 border-t border-border bg-floating px-5 py-3">
        <ReplyBar {...props} reply={reply} />
      </div>
    </SheetForm>
  )
}

/** The run's messages and what was said after, opened at the start of the result. */
function ResultMessages({ chat: shared, agentName }: ResultProps) {
  const chat = useModel(shared)
  const box = useRef<HTMLDivElement>(null)
  const shown = useRef(false)
  const { items, draft, isRunning: running } = chat.state
  const scope = `inbox:${resultId(chat.result)}`

  useEffect(() => {
    void shared.load()
  }, [shared])
  // First the result from its top, past the routine's instructions above it; then the newest in view, as a chat keeps it.
  useEffect(() => {
    const scroller = box.current?.closest('.overflow-y-auto')
    if (!scroller || chat.phase !== 'ready') return
    if (shown.current) {
      scroller.scrollTop = scroller.scrollHeight
      return
    }
    shown.current = true
    const last = box.current?.lastElementChild
    if (last && items.length > 1) scroller.scrollTop += last.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12
  }, [items.length, draft, running, chat.phase])

  if (chat.phase === 'loading') return <ProfileLoading label="Loading the result" />
  if (chat.phase === 'failed') {
    return (
      <div className="flex flex-col items-start gap-2 text-[13px]">
        <p className="text-secondary-ink">{chat.failure}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void chat.load()}>
          Try Again
        </Button>
      </div>
    )
  }
  return (
    <div ref={box} className="flex flex-col gap-2">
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
  )
}

function ReplyBar({ chat: shared, agentName, online, reply }: ResultProps & { reply: ReturnType<typeof useReply> }) {
  const chat = useModel(shared)
  const prompt = !online ? 'Offline. Reply when the gateway is back.' : chat.result.running ? 'Still running. Reply when it’s done.' : `Reply to continue with ${agentName}`
  return (
    <div className="flex flex-col gap-1.5">
      {chat.problem && <p className="text-[12.5px] text-danger">{chat.problem}</p>}
      <div className="flex items-end gap-2">
        <Textarea
          aria-label="Reply"
          placeholder={prompt}
          value={reply.text}
          rows={1}
          disabled={!chat.canReply || !online}
          onChange={(event) => reply.set(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
            event.preventDefault()
            reply.send()
          }}
          className="max-h-32 min-h-9 resize-none text-[14px]"
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button type="button" size="icon-sm" className="shrink-0 rounded-full" aria-label="Send" disabled={!reply.canSend} onClick={reply.send}>
              <ArrowUp aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Send</TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}

const streaming = (text: string): TranscriptItem => ({ id: -1, content: { kind: 'assistant', text }, rowId: null, reactions: [], date: null })
