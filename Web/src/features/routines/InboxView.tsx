/**
 * The Inbox on the Routines page: every Bot's routine results filed there, by day, newest first and unread in
 * bold. A routine's results of one day share a row. Beside it, where there's room, the result that's open
 * (`InboxResult.tsx`); and the unread count on the Routines buttons.
 */
import { ChevronDown, Mail, MailOpen } from 'lucide-react'
import { useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ProfileLoading, ProfileNote } from '@/features/profile/ProfileParts'
import { dayTitle, timeOf } from '@/features/routines/calendarWords'
import { cn } from '@/lib/utils'
import type { Contact } from '@/model/contact'
import { useModel } from '@/model/observable'
import { type InboxResult, resultId, resultLine, type RoutineInbox } from '@/model/routines/inbox'
import { inboxDays } from '@/model/routines/inboxDays'

export function InboxList({ inbox: shared, contactOf, open, online }: { inbox: RoutineInbox; contactOf: (profile: string) => Contact | undefined; open: (result: InboxResult) => void; online: boolean }) {
  const inbox = useModel(shared)
  const opened = inbox.chat ? resultId(inbox.chat.result) : null
  if (inbox.results.length === 0) {
    if (inbox.phase === 'loading' && online) return <ProfileLoading label="Loading the Inbox" />
    return <ProfileNote>{inbox.phase === 'failed' ? inbox.failure : 'No results yet. Routines set to send to the Inbox show here.'}</ProfileNote>
  }
  return (
    <div className="flex flex-col gap-3">
      {inboxDays(inbox.results).map((day) => (
        <section key={day.start} aria-label={dayTitle(day.start)} className="flex flex-col">
          <h2 className="px-2.5 pb-1 text-[12px] font-medium text-secondary-ink">{dayTitle(day.start)}</h2>
          {day.rows.map((results) => (
            <RoutineResults key={`${results[0]!.profile} ${results[0]!.routineId} ${results[0]!.routineName}`} results={results} contact={contactOf(results[0]!.profile)} opened={opened} open={open} mark={(result) => inbox.mark(result, result.unread)} />
          ))}
        </section>
      ))}
    </div>
  )
}

/** A routine's results of one day: the newest, and the others once asked for. */
function RoutineResults({ results, contact, opened, open, mark }: { results: InboxResult[]; contact: Contact | undefined; opened: string | null; open: (result: InboxResult) => void; mark: (result: InboxResult) => void }) {
  const [all, setAll] = useState(false)
  const [newest, ...others] = results as [InboxResult, ...InboxResult[]]
  const unread = others.filter((result) => result.unread).length
  const row = (result: InboxResult) => <InboxRow key={resultId(result)} result={result} contact={contact} isOpen={resultId(result) === opened} open={() => open(result)} mark={() => mark(result)} />
  return (
    <>
      {row(newest)}
      {others.length > 0 && (
        <button
          type="button"
          aria-expanded={all}
          aria-label={`${all ? 'Hide' : 'Show'} ${others.length} earlier from ${newest.routineName}${unread > 0 ? `, ${unread} unread` : ''}`}
          onClick={() => setAll(!all)}
          className="mb-1 ml-[52px] flex items-center gap-1 self-start rounded-md px-1.5 py-0.5 text-[12px] text-secondary-ink outline-none hover-fill focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {others.length} earlier
          {unread > 0 && <span className="text-new-line">· {unread} unread</span>}
          <ChevronDown aria-hidden="true" className={cn('size-3.5', all && 'rotate-180')} />
        </button>
      )}
      {all && others.map(row)}
    </>
  )
}

/** One result: the routine, its Bot, when it ran and how it went in a line. Unread in bold. */
function InboxRow({ result, contact, isOpen, open, mark }: { result: InboxResult; contact: Contact | undefined; isOpen: boolean; open: () => void; mark: () => void }) {
  const when = timeOf(result.delivered)
  const line = resultLine(result)
  const markLabel = result.unread ? 'Mark as Read' : 'Mark as Unread'
  const MarkIcon = result.unread ? MailOpen : Mail
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className={cn('row-fill flex items-start gap-1 rounded-lg pr-1.5', isOpen && 'bg-selection')}>
          <button
            type="button"
            data-row-button=""
            onClick={open}
            aria-current={isOpen || undefined}
            aria-label={`${result.unread ? 'Unread. ' : ''}${result.routineName}, from ${contact?.name ?? result.profile}, ${when}. ${line}`}
            aria-description="Opens the result"
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-2 pl-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
          >
            <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', result.unread ? 'bg-new-line' : 'bg-transparent')} />
            {contact ? <AgentAvatar contact={{ ...contact, activity: 'idle' }} size={30} showsStatus={false} /> : <span className="size-[30px] shrink-0" />}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex items-baseline gap-2">
                <span className={cn('min-w-0 flex-1 truncate text-[14px] text-ink', result.unread && 'font-semibold')}>{result.routineName}</span>
                <span className="shrink-0 text-[12px] text-secondary-ink tabular-nums">{when}</span>
              </span>
              <span className={cn('truncate text-[12.5px]', result.unread ? 'text-ink' : 'text-secondary-ink')}>
                {contact?.name ?? result.profile} · {line}
              </span>
            </span>
          </button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" variant="ghost" size="icon-xs" className="mt-1.5 text-secondary-ink" aria-label={markLabel} onClick={mark}>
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

/** The Inbox's unread count over a Routines button; nothing when all is read. */
export function InboxBadge({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <span aria-hidden="true" className="pointer-events-none absolute -top-1 -right-1 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-new-line px-1 text-[10px] font-semibold text-on-color tabular-nums">
      {count > 99 ? '99+' : count}
    </span>
  )
}
