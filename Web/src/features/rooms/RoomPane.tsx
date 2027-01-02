/**
 * A room, you and several Bots in one conversation. Messages without an @mention go to every Bot; with
 * mentions, only to those named. The shell draws the header (the room's name, which opens `RoomInfoPanel`)
 * above it; the message box is the composer's `RoomComposer`.
 *
 * The room reads new events while it's on screen: every 2 s, or every 30 s as a backstop where
 * the gateway says when it moves (`RoomThread.pollInterval`). Messages you sent show faded until
 * the room has them; who's replying shows after the newest message, then what waits on you: a
 * member asking to run a command, a reply that didn't finish, or a discussion the gateway paused.
 * Each Bot's name shows in its avatar's colour, a late reply quotes what it answers, and files
 * show as tiles under their message (`RoomMessageParts`).
 */
import { LoaderCircle } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useRef } from 'react'
import { announce } from '@/components/announce'
import { RoomAvatar } from '@/components/avatar/AgentAvatar'
import { composerState } from '@/features/composer/composerState'
import { selectedRange } from '@/features/composer/selectionReply'
import { quoteOfMessage, quoteOfSelection } from '@/features/composer/quotes'
import { memberColor } from '@/features/rooms/memberColor'
import { sendingFilesWords } from '@/features/rooms/roomFileWords'
import { RoomFilesRow, RoomReplyQuote } from '@/features/rooms/RoomMessageParts'
import { useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import type { WindowRows } from '@/model/chat/transcriptWindow'
import { newLineItem, type ReadableItem } from '@/model/chat/readState'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { type Contact, makeContact, profileOf } from '@/model/contact'
import { type ShownFile, widgetIn } from '@/model/pane/tabs'
import { splitNoteBeside } from '@/model/chat/voiceNote'
import { opensFiles, roomFileAt } from '@/model/rooms/roomFiles'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useGateway, useRoom } from '@/model/react'
import { roomContactId } from '@/model/rooms/room'
import { roomEditingUnavailable } from '@/model/rooms/roomEditing'
import type { RoomThread } from '@/model/rooms/RoomThread'
import { appearedAnnouncement } from '@/features/thread/announcements'
import { ApprovalCard } from '@/features/thread/cards/ApprovalCard'
import { PauseCard, RetryCard } from '@/features/thread/cards/RoomCards'
import { ChatContactContext, NoticeLine, WorkingRow } from '@/features/thread/FoldedLines'
import { WidgetContext, type WidgetChat } from '@/features/thread/InlineWidget'
import { ArtifactsIn } from '@/features/artifacts/ArtifactCard'
import { ItemView, type MemberAuthor, UserBubbleContent } from '@/features/thread/ItemView'
import { MediaContext, type MediaSource } from '@/features/thread/mediaSource'
import { usePictureViewer } from '@/features/pictures/PictureViewer'
import { type MessageActions, MessageActionsContext } from '@/features/thread/messageActions'
import { DateLabel, Transcript } from '@/features/thread/Transcript'
import { useFinderJump, useFinding } from '@/features/thread/chatFinder'
import { messagePins } from '@/features/thread/messagePins'
import { receivedCount } from '@/features/thread/NewMessagesPill'
import { useAsked } from '@/features/thread/replyShading'
import { AskedContext } from '@/features/thread/shadeMarks'
import { cn } from '@/lib/utils'
import { useLabs } from '@/model/settings/labs'
import { copyChatLink, useLinkedMessage } from '@/features/shell/chatLinks'
import { isToolActivity, type Row, widgetSuccession } from '@/features/thread/transcriptRows'
import { Centred, ConversationFrame, LoadFailed } from '@/features/thread/ThreadPane'
import '@/features/thread/thread.css'

export function RoomPane({ gatewayId, roomId, header }: { gatewayId: string; roomId: string; header?: ReactNode }) {
  const gateway = useGateway(gatewayId)
  const contactId = roomContactId(roomId)
  const room = useRoom(contactId)
  const contact = gateway?.contact(contactId) ?? null

  // Read new events while the room is on screen; the gateway's word on a change reads it sooner.
  useEffect(() => room?.watch(), [room])

  if (!gateway || !contact) return null
  return (
    <ConversationFrame gatewayId={gatewayId} contactId={contactId} header={header}>
      {(openFile) => {
        if (!room || room.phase === 'loading') {
          return (
            <Centred>
              <LoaderCircle role="status" aria-label={`Loading ${contact.name}`} className="size-4 animate-spin text-secondary-ink" />
            </Centred>
          )
        }
        if (room.phase === 'failed') return <LoadFailed text={room.failure ?? `${contact.name} didn’t load.`} onRetry={() => void room.sync()} />
        return (
          <ArtifactsIn gateway={gateway} contact={contact} room={room}>
            <RoomConversation gateway={gateway} contact={contact} room={room} openFile={openFile} />
          </ArtifactsIn>
        )
      }}
    </ConversationFrame>
  )
}

/** A room member's name, avatar and colour: the Bot's own from the sidebar when it's on this gateway. A member who left keeps them. */
function memberAuthor(room: RoomThread, agents: readonly Contact[], memberId: string): MemberAuthor | null {
  const member = room.state.anyMember(memberId)
  if (!member) return null
  const agent = member.profile === undefined ? undefined : agents.find((bot) => profileOf(bot) === member.profile)
  if (agent) return { name: agent.name, contact: { ...agent, activity: 'idle' }, handle: member.handle, color: memberColor(agent) }
  const contact = makeContact({ id: member.profile ?? member.id, name: member.handle })
  return { name: room.state.name(memberId), contact, handle: member.handle, color: memberColor(contact) }
}

function readableOf(item: TranscriptItem): ReadableItem {
  const content = item.content
  const text = content.kind === 'user' || content.kind === 'member' || content.kind === 'assistant' ? content.text : undefined
  return { id: item.id, kind: content.kind, text, date: item.date }
}

function RoomConversation({ gateway, contact, room, openFile }: { gateway: GatewayModel; contact: Contact; room: RoomThread; openFile: (file: ShownFile) => void }) {
  const route = useShellRoute()
  const navigation = useShellNavigation()
  const items = room.state.items
  // Hidden Bots too: one may still be in the room.
  const agents = useMemo(() => [...gateway.contacts, ...gateway.hiddenBots].filter((bot) => bot.kind === 'agent'), [gateway.contacts, gateway.hiddenBots])
  const members = useMemo(() => contact.memberIds.flatMap((id) => gateway.contact(id) ?? []), [contact.memberIds, gateway])
  const author = (memberId: string) => memberAuthor(room, agents, memberId)

  // Each room's transcript is its own view, so this runs as each one opens. Once per visit: a
  // second call would take the NEW line away.
  const openedOnce = useRef(false)
  useEffect(() => {
    if (openedOnce.current) return
    openedOnce.current = true
    room.opened()
  }, [room])

  const routeJump = route.messageId === null || Number.isNaN(Number(route.messageId)) ? null : Number(route.messageId)
  // Rooms read their whole log, so Find reaches all of it.
  const finder = useFinding(contact.id, items, () => true)
  const finderJump = useFinderJump(finder)
  const linkJump = useLinkedMessage(gateway.id, contact.id, items, { missing: (text) => finder?.say(text) })

  // A member asking to run a command may be out of sight.
  const approvals = room.approvals.length
  const approvalsBefore = useRef(approvals)
  useEffect(() => {
    const asking = room.approvals[room.approvals.length - 1]
    if (asking) {
      const name = author(asking.memberId)?.name ?? asking.memberId
      const text = appearedAnnouncement({ approvals: approvalsBefore.current, questions: 0, secrets: 0, vault: 0, connections: 0 }, { approvals, questions: 0, secrets: 0, vault: 0, connections: 0 }, name)
      if (text) announce(text)
    }
    approvalsBefore.current = approvals
    // Only as the count changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approvals])

  const datedItems = useMemo(() => items.filter((item) => !isToolActivity(item)), [items])
  const readable = useMemo(() => items.map(readableOf), [items])
  const newLineValue = room.newLine ? newLineItem(room.newLine, readable) : null
  const newLine = newLineValue === null ? null : Number(newLineValue)

  /** The paused discussion, once the room is quiet. A reply that didn't finish comes first: it holds the room, and two cards with a way to carry on would be one too many. */
  const pause = room.retries.length === 0 && room.approvals.length === 0 && !room.isBusy && room.pending.length === 0 ? room.pause : null

  const actions = useRoomActions(gateway, contact, room, agents)
  const isOnline = gateway.linkState.isOnline
  const opener = useRef(openFile)
  useEffect(() => {
    opener.current = openFile
  }, [openFile])
  // A member's picture is read from its own profile, as MemberMedia reads it.
  const memberOf = (memberId: string) => {
    const member = author(memberId)
    return { name: member?.name ?? memberId, profile: member?.contact ? profileOf(member.contact) : null }
  }
  // A picture sent with a message can't be shown where the gateway doesn't send files back.
  const pictures = usePictureViewer(items, contact.name, contact.id, memberOf, opensFiles(room) ? room.state.files : undefined)
  // Files a room's replies name are on the gateway, not in one Bot's chat.
  const media = useMemo<MediaSource>(
    () => ({ gatewayId: gateway.id, profile: null, sessionId: null, isDemo: gateway.isDemo, openFile: (file) => opener.current(file), openPicture: pictures.open, openPile: pictures.openPile, roomFile: (address) => roomFileAt(room, address), isOnline }),
    [gateway.id, gateway.isDemo, room, pictures.open, pictures.openPile, isOnline]
  )
  // A room's widgets can't send: there's no one Bot's chat for a message to go to.
  const widgets = useMemo<WidgetChat>(() => ({ send: null, turnsEnded: 0, succession: widgetSuccession(items), openInTab: (file, profile) => navigation.openTab(widgetIn(contact, profile, file)) }), [items, navigation, contact])
  const asked = useAsked(items)

  const live = (
    <>
      {room.pending.map((message) => {
        const files = message.files ?? []
        return (
          // The room beside or under it is its bar's once it's sent (MessageBar.tsx), so nothing moves then.
          <div key={message.id} role="group" aria-label={files.length > 0 ? `${sendingFilesWords(files)} ${message.text}` : `Sending: ${message.text}`} className={cn('row-rise flex flex-col items-end gap-1 opacity-60', replyBubbles ? 'wide:pl-[94px]' : 'wide:pb-[25.5px]')}>
            {message.text !== '' && <UserBubbleContent text={message.text} />}
            {files.length > 0 && <span className="text-[12px] text-secondary-ink">{sendingFilesWords(files)}</span>}
          </div>
        )
      })}
      {[...room.working].sort().map((memberId) => {
        const who = author(memberId)
        if (!who) return null
        // A lead's first turn on a message picks who answers it; the reply comes after.
        const picking = memberId === room.leadId && memberId === room.state.choosingLead
        return (
          <ChatContactContext.Provider key={memberId} value={who.contact}>
            <WorkingRow words={{ text: picking ? `${who.name} is picking who answers…` : `${who.name} is replying…`, since: room.workingSince[memberId] }} />
          </ChatContactContext.Provider>
        )
      })}
      {room.isBusy && room.working.size === 0 && (
        // An older gateway says only that someone is answering, not who.
        <span role="status" className="flex min-h-7 items-center gap-2 pl-2 select-none">
          <RoomAvatar members={members} size={24} />
          <span className="text-[13px] text-secondary-ink">Bots are replying…</span>
        </span>
      )}
    </>
  )

  const cards = (
    <>
      {room.approvals.map((approval, index) => {
        const name = author(approval.memberId)?.name ?? approval.memberId
        return (
          <ApprovalCard
            key={approval.id}
            // A room's command is allowed once or not at all: its members' chats keep their own lists.
            approval={{ ...approval.prompt, choices: ['once', 'deny'] }}
            showsKeys={index === 0}
            agentName={name}
            disabled={!isOnline && !gateway.isDemo}
            onAnswer={(choice) => room.answer(approval, choice)}
          />
        )
      })}
      {room.retries.map((taskId) => {
        const member = room.retryMember(taskId)
        return (
          <RetryCard
            key={taskId}
            agentName={member === null ? null : (author(member)?.name ?? null)}
            canRetry={!room.unretryable.has(taskId)}
            othersBusy={room.dismissStopsOthers(taskId) && (room.isBusy || room.pending.length > 0 || room.retries.length > 1)}
            onRetry={() => room.retry(taskId)}
            onDismiss={() => room.dismiss(taskId)}
          />
        )
      })}
      {pause && <PauseCard limit={pause.limit} left={room.continuesLeft(pause)} unavailable={roomEditingUnavailable(gateway)} canContinue={room.canSend} onContinue={() => room.carryOn(pause)} onLeave={() => room.leavePaused(pause)} />}
    </>
  )

  const { clearBox, replyBubbles } = useLabs()
  const waits = room.approvals.length + room.retries.length > 0 || pause !== null

  const counts = useMemo<WindowRows>(() => ({ shown: (index) => !isToolActivity(items[index]) }), [items])
  const rows = (start: number, until: number | null): Row[] => {
    const shown: Row[] = []
    items.forEach((item, index) => {
      if (index >= start && index < (until ?? items.length) && !isToolActivity(item)) shown.push({ kind: 'item', index, id: item.id })
    })
    // Short of the newest, what goes with them isn't shown.
    return until === null ? [...shown, { kind: 'live', id: -1 }, { kind: 'cards', id: -2 }] : shown
  }

  const renderRow = (row: Row, dates: ReadonlyMap<number, string>): ReactNode => {
    if (row.kind === 'live') return live
    // Marked, for the way down to it.
    if (row.kind === 'cards') return waits ? <div className="contents" data-waiting-cards="">{cards}</div> : cards
    if (row.kind !== 'item') return null
    const item = items[row.index]
    const date = dates.get(item.id)
    const files = room.state.files.get(item.id)
    // What a voice note says shows under it, not in the bubble.
    const said = item.content.kind === 'user' && files ? splitNoteBeside(item.content.text, files.map(({ name }) => name)) : null
    const shown = item.content.kind === 'user' && said?.transcript ? { ...item, content: { ...item.content, text: said.text } } : item
    const quote = item.content.kind === 'member' ? room.state.replyTo(item.id) : undefined
    const quoted = quote && quote.memberId !== null ? author(quote.memberId) : null
    // Files alone are a message: no empty bubble over them.
    const filesRow = files && <RoomFilesRow files={files} transcript={said?.transcript} room={room} isMine={item.content.kind === 'user'} openFile={openFile} />
    const filesOnly = shown.content.kind === 'user' && shown.content.text === '' && files !== undefined
    return (
      <>
        {date && <DateLabel text={date} />}
        {quote && <RoomReplyQuote author={quote.memberId === null ? 'You' : (quoted?.name ?? room.state.name(quote.memberId))} text={quote.text} color={quoted?.color ?? null} onShow={() => navigation.openContact(contact.id, { messageId: quote.itemId })} />}
        {filesOnly ? filesRow : <ItemView item={shown} scope={contact.id} agentName={contact.name} author={item.content.kind === 'member' ? author(item.content.id) : null} writing={room.isBusy && row.index === items.length - 1} files={filesRow} />}
      </>
    )
  }

  const header = (
    <>
      {!room.driverRunning && <NoticeLine text="The gateway’s room service isn’t running, so Bots won’t answer." />}
      {items.length === 0 && room.pending.length === 0 && (
        <div className="pt-10">
          <NoticeLine text="Say hello to everyone." />
        </div>
      )}
    </>
  )

  const arrival = [items.length, room.pending.length, room.working.size, room.retries.length, room.approvals.length, pause ? 1 : 0].join('|')
  // A message stays the same count from sending to the room confirming it.
  const sent = items.filter((item) => item.content.kind === 'user').length + room.pending.length

  return (
    <MessageActionsContext.Provider value={actions}>
      <MediaContext.Provider value={media}>
        <WidgetContext.Provider value={widgets}>
          <AskedContext.Provider value={asked}>
            <Transcript
              items={items}
              load={0}
              lineLoads={room.lineLoads}
              rows={rows}
              counts={counts}
              renderRow={renderRow}
              datedItems={datedItems}
              newLine={newLine}
              target={routeJump ?? linkJump.target ?? finderJump}
              onJumped={() => {
                if (routeJump !== null) navigation.clearMessageJump()
                else if (linkJump.target !== null) linkJump.taken()
                else finder?.jumpTaken()
              }}
              arrival={arrival}
              sent={sent}
              received={receivedCount(items)}
              header={header}
              waits={clearBox && waits}
              label={`Conversation in ${contact.name}`}
            />
          </AskedContext.Provider>
          {pictures.viewer}
        </WidgetContext.Provider>
      </MediaContext.Provider>
    </MessageActionsContext.Provider>
  )
}

/** Reply and copy; rooms have no reactions, edits or read marks. Quoting a Bot sends your message to that Bot only. */
function useRoomActions(gateway: GatewayModel, contact: Contact, room: RoomThread, agents: readonly Contact[]): MessageActions {
  return useMemo<MessageActions>(() => {
    const composer = () => composerState(gateway.id, contact.id)
    /** Who wrote it and how to address them: a member's handle mentions it. */
    const sender = (item: TranscriptItem): { author: string; mention: string | null } => {
      if (item.content.kind !== 'member') return { author: 'You', mention: null }
      const id = item.content.id
      const handle = room.state.anyMember(id)?.handle ?? null
      return { author: memberAuthor(room, agents, id)?.name ?? handle ?? id, mention: handle }
    }
    const never = () => false
    return {
      agentName: contact.name,
      canReact: never,
      react: () => {},
      reply: (item) => {
        if (item.content.kind !== 'user' && item.content.kind !== 'member') return
        const { author, mention } = sender(item)
        composer().reply(gateway.drafts, quoteOfMessage(author, item.content.text, mention))
      },
      // As a reply: words from a member's message address that member.
      quote: (item, words) => {
        const { author, mention } = sender(item)
        composer().replyToWords({ quote: quoteOfSelection(author, words, mention), range: selectedRange() })
      },
      canEdit: never,
      canRetry: never,
      canRewind: never,
      rewindUnavailable: () => null,
      edit: () => {},
      retry: () => {},
      undo: () => {},
      markUnread: null,
      pins: messagePins(gateway, contact.id, (item) => (item.content.kind === 'member' ? sender(item).author : item.content.kind === 'user' ? 'You' : contact.name)),
      copyLink: (item) => copyChatLink(gateway, contact.id, item)
    }
  }, [gateway, contact, room, agents])
}
