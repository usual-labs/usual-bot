/**
 * Port of UsualUI/Contacts/MessageResults.swift and the message parts of CommandPalette.swift and
 * the iPhone's ContactList.swift (`messageSection`): messages that match a search.
 *
 * The shell renders it in two places: under the matching chats in the phone's list (`list`), and
 * after the chats and actions in the ⌘K palette (`palette`, inside cmdk's list). What this browser
 * holds shows at once; the gateway is asked about older history once typing pauses, and its finds
 * join as they arrive, marked "Earlier". A result opens its chat at that message.
 */
import { LoaderCircle } from 'lucide-react'
import { useEffect } from 'react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { useShellNavigation } from '@/features/shell/navigation'
import { stamp } from '@/features/sidebar/speech'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useGateway } from '@/model/react'
import { messageSearcher, type MessageSearchStatus } from '@/model/search/MessageSearcher'
import { hitId, isEarlier, type MessageHit, MessageSearch } from '@/model/search/messageSearch'
import { cn } from '@/lib/utils'
import { isDesktop } from '@/lib/desktop'

export function SearchResults({
  gatewayId,
  query,
  variant,
  onOpen,
  nothingElse = false
}: {
  gatewayId: string
  query: string
  variant: 'list' | 'palette'
  onOpen?: () => void
  /** The palette found no chats or actions either: this says that nothing matches at all. */
  nothingElse?: boolean
}) {
  const gateway = useGateway(gatewayId)
  if (!gateway) return null
  return <Results gateway={gateway} query={query} variant={variant} onOpen={onOpen} nothingElse={nothingElse} />
}

function Results({ gateway, query, variant, onOpen, nothingElse }: { gateway: GatewayModel; query: string; variant: 'list' | 'palette'; onOpen?: () => void; nothingElse: boolean }) {
  const searcher = messageSearcher(gateway)
  useModel(searcher.gatewaySearch)
  const navigation = useShellNavigation()

  // Asks the gateway once typing pauses; a new query replaces the last, and leaving ends it.
  useEffect(() => searcher.lookUp(query), [searcher, query])
  useEffect(() => () => searcher.lookUp(''), [searcher])

  const term = query.trim()
  if (!term) return null
  const searches = MessageSearch.parse(query) !== null
  const hits = searcher.hits(query)
  const status = searcher.status(query)
  const byId = new Map([...gateway.contacts].map((contact) => [contact.id, contact]))
  const shown = hits.flatMap((hit) => {
    const contact = byId.get(hit.contactId)
    return contact ? [{ hit, contact }] : []
  })
  const membersOf = (contact: Contact) => contact.memberIds.flatMap((id) => byId.get(id) ?? gateway.contact(id) ?? [])

  const open = (hit: MessageHit) => {
    onOpen?.()
    const jump = (itemId: number) => navigation.openContact(hit.contactId, { messageId: itemId, replace: isEarlier(hit) })
    // Found by the gateway in history this browser hasn't loaded: open the chat, load it, then jump.
    if (isEarlier(hit)) navigation.openContact(hit.contactId)
    void searcher.finder.show(hit, searcher, jump)
  }

  if (variant === 'palette') {
    if (!shown.length && nothingElse) {
      return status === 'searching' ? (
        <StatusLine status={status} className="px-2.5 py-7" />
      ) : (
        <p role="status" className="py-7 text-center text-[13px] text-secondary-ink">
          {searches ? `No chats, messages or actions match “${term}”` : `Nothing matches “${term}”`}
        </p>
      )
    }
    if (!searches) return null
    return (
      <>
        {shown.length > 0 ? (
          <CommandGroup heading="Messages" className="p-0">
            {shown.map(({ hit, contact }) => (
              <CommandItem key={hitId(hit)} value={`message:${hitId(hit)}`} onSelect={() => open(hit)} className="h-[50px] gap-3 rounded-[12px] px-2.5" aria-label={spokenLabel(hit, contact.name)}>
                <HitRow hit={hit} contact={contact} members={membersOf(contact)} avatarSize={32} />
              </CommandItem>
            ))}
          </CommandGroup>
        ) : (
          <div className="flex flex-col">
            <p role="heading" aria-level={3} className="px-2.5 pt-2.5 pb-1 text-[12px] font-semibold text-secondary-ink">
              Messages
            </p>
            {status !== 'searching' && <p className="px-2.5 py-2 text-[13px] text-secondary-ink">No messages match “{term}”</p>}
          </div>
        )}
        <StatusLine status={status} className="px-2.5 py-2" />
      </>
    )
  }

  if (!searches) return null
  return (
    <section aria-labelledby="message-results" className="mt-2 px-4">
      <h2 id="message-results" className="px-1 pt-3 pb-1 text-[17px] font-semibold text-ink">
        Messages
      </h2>
      {!shown.length && status !== 'searching' && <p className="px-1 py-2 text-[15.5px] text-secondary-ink">No messages match “{term}”</p>}
      <ul className="flex flex-col">
        {shown.map(({ hit, contact }) => (
          <li key={hitId(hit)}>
            <button
              type="button"
              onClick={() => open(hit)}
              aria-label={spokenLabel(hit, contact.name)}
              className="flex min-h-[60px] w-full cursor-pointer items-center rounded-[12px] px-1 py-1 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-selection"
            >
              <HitRow hit={hit} contact={contact} members={membersOf(contact)} avatarSize={44} large />
            </button>
          </li>
        ))}
      </ul>
      <StatusLine status={status} className="px-1 py-2" />
    </section>
  )
}

/** A message found by search: the chat's avatar and name, and a line of the message with the words you typed in bold. */
function HitRow({ hit, contact, members, avatarSize, large = false }: { hit: MessageHit; contact: Contact; members: Contact[]; avatarSize: number; large?: boolean }) {
  const when = whenSaid(hit)
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3" aria-hidden="true">
      <ContactAvatar contact={contact} members={members} size={avatarSize} showsStatus={false} />
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className={cn('min-w-0 flex-1 truncate font-medium text-ink', large ? 'text-[17px]' : 'text-[14px]')}>{contact.name}</span>
          {when && <span className={cn('shrink-0 text-secondary-ink/75', large ? 'text-[14px]' : 'text-[12px]')}>{when}</span>}
        </span>
        <span className={cn('truncate text-secondary-ink', large ? 'text-[15.5px]' : 'text-[12.5px]')}>
          <Snippet hit={hit} />
        </span>
      </span>
    </span>
  )
}

/** The snippet after who wrote it, its matches in bold. */
function Snippet({ hit }: { hit: MessageHit }) {
  const parts: React.ReactNode[] = [authorPrefix(hit)]
  let cursor = 0
  for (const match of hit.matches) {
    if (match.start < cursor) continue
    parts.push(hit.snippet.slice(cursor, match.start))
    parts.push(
      <b key={match.start} className="font-semibold text-ink">
        {hit.snippet.slice(match.start, match.end)}
      </b>
    )
    cursor = match.end
  }
  parts.push(hit.snippet.slice(cursor))
  return <>{parts}</>
}

/** Under the results: the gateway is still searching, or can't be asked. */
function StatusLine({ status, className }: { status: MessageSearchStatus; className?: string }) {
  if (status === 'idle') return null
  return (
    <p role="status" className={cn('flex items-center gap-2 text-[12.5px] text-secondary-ink', className)}>
      {status === 'searching' && <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />}
      {status === 'searching' ? 'Searching older messages on the gateway…' : `Not connected, so only messages ${isDesktop ? 'on this Mac' : 'in this browser'} are searched.`}
    </p>
  )
}

/** Who wrote it, before the snippet; nothing for the chat's own Bot, whose name is above. */
export function authorPrefix(hit: MessageHit): string {
  if (hit.author.kind === 'you') return 'You: '
  if (hit.author.kind === 'member') return `${hit.author.name}: `
  return ''
}

/** When it was said; for a message the gateway found, only that it's older than what's loaded. */
export function whenSaid(hit: MessageHit, now = Date.now()): string {
  if (hit.date !== null) return stamp(hit.date, now)
  return isEarlier(hit) ? 'Earlier' : ''
}

/** One phrase for screen readers: "Atlas, message: You: …, Yesterday". */
export function spokenLabel(hit: MessageHit, chat: string): string {
  const when = isEarlier(hit) ? 'earlier message, found on the gateway' : whenSaid(hit)
  return when ? `${chat}, message: ${authorPrefix(hit)}${hit.snippet}, ${when}` : `${chat}, message: ${authorPrefix(hit)}${hit.snippet}`
}
