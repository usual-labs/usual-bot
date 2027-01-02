/** A room: you and several Bots in one conversation. Without a mention a message goes to whoever the room picks; with one, only to those it names. */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { announce } from '@/components/announce'
import { composerShown } from '@/features/composer/composerState'
import { memberColor } from '@/features/rooms/memberColor'
import { appearedAnnouncement } from '@/features/thread/announcements'
import { receivedCount } from '@/features/thread/NewMessagesPill'
import { useAsked } from '@/features/thread/replyShading'
import { AskedContext } from '@/features/thread/shadeMarks'
import { widgetSuccession } from '@/features/thread/transcriptRows'
import type { ReadableItem } from '@/model/chat/readState'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { makeContact, profileOf } from '@/model/contact'
import { useModel } from '@/model/observable'
import type { RoomThread } from '@/model/rooms/RoomThread'
import { useLabs } from '@/model/settings/labs'
import { pausedIn, RoomCards } from '../cards/RoomCards'
import { useRoomActions } from '../chat/actions'
import type { ChatProps } from '../chat/BotChat'
import { FindBars } from '../chat/FindBars'
import { Frame } from '../chat/Frame'
import { goingOut } from '../chat/going'
import { Bots } from '../chat/Lines'
import { type Place, PlaceContext } from '../chat/place'
import { Row } from '../chat/Row'
import { type AuthorOf, type ChatRow, newLineOf, roomRows, roomSaid } from '../chat/rows'
import { Loading, LoadFailed, Quiet } from '../chat/Start'
import { replyCount } from '../chat/taps'
import { useChatFinder, useTarget, useVisit } from '../chat/visit'
import { type WidgetChat, Widgets } from '../chat/Widget'
import { RoomBox } from '../composer/RoomBox'
import { showChatPictures, showPile } from '../files/gallery'
import { Files, type FileSource } from '../files/source'

const nothing: ChatRow[] = []

function readable({ id, content, date }: TranscriptItem): ReadableItem {
  return { id, kind: content.kind, text: content.kind === 'user' || content.kind === 'member' || content.kind === 'assistant' ? content.text : undefined, date }
}

export function RoomChat({ gateway, contact, room, item, link, taken, asked }: ChatProps & { room: RoomThread }) {
  useModel(goingOut)
  const { id, name } = contact
  const { clearBox } = useLabs()
  const { items } = room.state
  // Reads what's new while it's on screen; the gateway's word on a change reads it sooner.
  useEffect(() => room.watch(), [room])
  useEffect(() => composerShown(gateway.id, id), [gateway, id])

  const { isOpen } = useVisit(gateway, id, room.phase === 'ready', () => room.opened())
  // A room has all of itself, so Find reaches it all.
  const { finder, marks } = useChatFinder(id, items, () => true)
  const { target, onJumped } = useTarget({ finder, items, item, link, returnTo: null, isWhole: room.phase === 'ready', taken })

  // Hidden Bots too: one may still be in the room.
  const { contacts, hiddenBots } = gateway
  const { state } = room
  const who = `${state.members.length}`
  const authorOf = useMemo<AuthorOf>(() => {
    const bots = [...contacts, ...hiddenBots].filter((bot) => bot.kind === 'agent')
    const known = new Map<string, ReturnType<AuthorOf>>()
    return (memberId) => {
      const found = known.get(memberId)
      if (found) return found
      const member = state.anyMember(memberId)
      if (!member) return null
      const bot = member.profile === undefined ? undefined : bots.find((other) => profileOf(other) === member.profile)
      const face = bot ? { ...bot, activity: 'idle' as const } : makeContact({ id: member.profile ?? member.id, name: member.handle })
      const author = { id: memberId, name: bot?.name ?? state.name(memberId), contact: face, handle: member.handle, color: memberColor(face), profile: bot ? profileOf(bot) : null }
      known.set(memberId, author)
      return author
    }
    // `who`: someone joined or left.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts, hiddenBots, state, who])

  // One asking to run a command may be out of sight.
  const approvals = room.approvals.length
  const before = useRef(approvals)
  useEffect(() => {
    const asking = room.approvals.at(-1)
    const none = { questions: 0, secrets: 0, vault: 0, connections: 0 }
    const words = asking && appearedAnnouncement({ approvals: before.current, ...none }, { approvals, ...none }, authorOf(asking.memberId)?.name ?? asking.memberId)
    if (words) announce(words)
    before.current = approvals
    // Only as how many changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approvals])

  const newLine = useMemo(() => newLineOf(room, items.map(readable)), [room, items, room.newLine])
  const said = useMemo(() => roomSaid({ items, load: 0, newLine }, room, authorOf), [items, newLine, room, authorOf])
  const needsYou = approvals > 0 || room.retries.length > 0 || pausedIn(room) !== null
  const rows = isOpen ? roomRows(room, said, authorOf, needsYou, goingOut.of(id)) : nothing
  const received = useMemo(() => receivedCount(items), [items])
  const askedBefore = useAsked(items)
  const replies = useMemo(() => replyCount(items), [items])

  const actions = useRoomActions(gateway, contact, room, authorOf)
  const place = useMemo<Place>(() => ({ gateway, contact, thread: null, room, actions, finder, marks }), [gateway, contact, room, actions, finder, marks])
  const { isOnline } = gateway.linkState
  const files = useMemo(() => {
    // Files a room's replies name are on the gateway, not in one Bot's chat.
    const source: FileSource = {
      gatewayId: gateway.id,
      isDemo: gateway.isDemo,
      isOnline,
      profile: null,
      sessionId: null,
      sentImages: undefined,
      openPicture: (path, profile) => showChatPictures({ source, items: finder.items(), name, path, profile, go: (at) => finder.go(at) }),
      openPile: (paths, profile) => showPile({ source, items: finder.items(), name, paths, profile, go: (at) => finder.go(at) })
    }
    return source
  }, [gateway, isOnline, name, finder])
  // There's no one Bot's chat for what a widget sends to go to.
  const widgets = useMemo<WidgetChat>(() => ({ send: null, turnsEnded: 0, succession: widgetSuccession(items) }), [items])
  const special = useCallback(() => <RoomCards authorOf={authorOf} />, [authorOf])

  const header =
    room.phase === 'failed' ? (
      <LoadFailed words={room.failure ?? `${name} didn’t load.`} retry={() => void room.sync()} />
    ) : room.phase === 'loading' ? (
      <Loading name={name} since={null} />
    ) : (
      <>
        {!room.driverRunning && <Quiet>The gateway’s room service isn’t running, so Bots won’t answer.</Quiet>}
        {items.length === 0 && room.pending.length === 0 && <Quiet>Say hello to everyone, or use @ to talk to one Bot.</Quiet>}
      </>
    )

  return (
    <PlaceContext.Provider value={place}>
      <Files.Provider value={files}>
        <Widgets.Provider value={widgets}>
          <Bots.Provider value={contacts}>
            <AskedContext.Provider value={askedBefore}>
              <Frame chat={id} asksAt={clearBox && needsYou ? 'cards' : null} load={0} lineLoads={room.lineLoads} asked={asked} rows={rows} renderRow={(row) => <Row row={row} special={special} />} received={received} replies={replies} isRunning={room.working.size > 0} target={target} onJumped={onJumped} marks={marks} header={header} top={<FindBars gateway={gateway} contact={contact} finder={finder} />} bottom={(sent) => <RoomBox onSent={sent} />} />
            </AskedContext.Provider>
          </Bots.Provider>
        </Widgets.Provider>
      </Files.Provider>
    </PlaceContext.Provider>
  )
}
