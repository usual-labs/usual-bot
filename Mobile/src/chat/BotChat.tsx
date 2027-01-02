/** A chat with a Bot: what's been said, and the message box. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { composerShown } from '@/features/composer/composerState'
import { useAsked } from '@/features/thread/replyShading'
import { AskedContext } from '@/features/thread/shadeMarks'
import type { MessageRef } from '@/model/links/messageRef'
import { appearedAnnouncement, type WaitingCards } from '@/features/thread/announcements'
import { useRowStatus } from '@/features/status/useChatStatus'
import { receivedCount } from '@/features/thread/NewMessagesPill'
import { useChatEnd } from '@/features/thread/useChatEnd'
import { usePassed } from '@/components/usePassed'
import { useArtifactList } from '@/features/artifacts/useArtifactsOf'
import { cardsIndex, liveCards, widgetSuccession } from '@/features/thread/transcriptRows'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { FindEarlier } from '@/model/chat/threadEarlier'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useLiveScreen } from '@/features/screen/useLiveScreen'
import { useApp } from '@/model/react'
import { useLabs } from '@/model/settings/labs'
import { readAloudModel } from '@/model/voice/readAloud'
import { Cards, Failure } from '../cards/Cards'
import { ChatBox } from '../composer/ChatBox'
import { showChatPictures, showPile } from '../files/gallery'
import { Files, type FileSource } from '../files/source'
import { useChatActions } from './actions'
import { phoneHub } from '../screen/ways'
import { FindBars } from './FindBars'
import { Frame } from './Frame'
import { goingOut } from './going'
import { Bots, TheBot, WaitingAsks } from './Lines'
import { type Place, PlaceContext } from './place'
import { Row } from './Row'
import { type ChatRow, chatRows, chatSaid, newLineOf } from './rows'
import { Earlier, EmptyChat, Loading, LoadFailed, Quiet } from './Start'
import { StatusCapsule } from './Status'
import { replyCount } from './taps'
import { useCardsAfter, useChatFinder, useTarget, useVisit } from './visit'
import { type WidgetChat, Widgets } from './Widget'

const nothing: ChatRow[] = []

export interface ChatProps {
  gateway: GatewayModel
  contact: Contact
  /** A message to go to. */
  item: number | undefined
  link: MessageRef | undefined
  taken: () => void
  /** Changes when it's opened again while it's on screen. */
  asked: number | undefined
  /** What the buttons at the top need of the chat. */
}

export function BotChat({ gateway, contact, thread, item, link, taken, asked }: ChatProps & { thread: ChatThread }) {
  useModel(goingOut)
  const { id, name } = contact
  const { all: items, items: recent, failure, replyTimes, isRunning, madeArtifacts, live, turnStartIndex } = thread.state
  const load = thread.transcriptLoad
  const isReady = thread.phase === 'ready' || items.length > 0

  const { isOpen, returnTo } = useVisit(gateway, id, isReady, () => thread.opened())
  const hasAll = () => thread.hasFullHistory && !thread.hasEarlier
  const reach = useCallback<FindEarlier>((find, options) => thread.findEarlier(find, options), [thread])
  const { finder, marks } = useChatFinder(id, items, hasAll, reach)
  const { target, onJumped } = useTarget({ finder, items, item, link, returnTo, isWhole: thread.phase === 'ready' && (thread.hasFullHistory || thread.isAttached), taken })
  // Whether the chat goes back further than what it opened with, asked once for each copy of it.
  const { phase, isAttached } = thread
  useEffect(() => void thread.checkEarlier(), [thread, load, phase, isAttached])
  const loadEarlier = useCallback(() => void thread.loadEarlier(), [thread])
  useEffect(() => composerShown(gateway.id, id), [gateway, id])
  useEffect(() => () => readAloudModel.stopIn(`${gateway.id}\u0000${id}`), [gateway, id])

  // MARK: What waits on you

  const waiting: WaitingCards = { approvals: thread.approvals.length, questions: thread.questions.length, secrets: thread.secrets.length, vault: thread.vaultPrompts.length, connections: thread.connection ? 1 : 0 }
  const cardsAt = cardsIndex(items, useCardsAfter(thread.needsYou, items, load))
  const waitingBefore = useRef(waiting)
  useEffect(() => {
    // It may be out of sight, or VoiceOver elsewhere in the chat.
    const words = appearedAnnouncement(waitingBefore.current, waiting, name)
    if (words) announce(words)
    waitingBefore.current = waiting
  })

  // MARK: The rows

  const newLine = newLineOf(thread, thread.readableItems())
  const isForABot = isRunning && thread.turnIsForABot
  const artifacts = useArtifactList(gateway, contact)
  const making = liveCards(madeArtifacts, usePassed(live.artifacts.writingSince, 1500))
  const turnStart = items.length - recent.length + turnStartIndex
  const { statusPlace, clearBox, replyBubbles } = useLabs()
  const said = useMemo(
    () => chatSaid({ items, load, newLine, cardsAt, failure, times: replyTimes, isRunning, isForABot, making, turnStart, artifacts, inBubbles: replyBubbles }),
    [items, load, newLine, cardsAt, failure, replyTimes, isRunning, isForABot, making, turnStart, artifacts, replyBubbles]
  )
  const status = useRowStatus(gateway, thread)
  const end = useChatEnd(id, thread)
  const liveScreen = useLiveScreen(phoneHub(useApp()), gateway, contact, thread)
  const rows = isOpen ? chatRows(thread, said, goingOut.of(id), statusPlace === 'row' ? status : null, liveScreen, end) : nothing
  const hasCards = Object.values(waiting).some((count) => count > 0)
  const asksAt = !clearBox ? null : hasCards ? 'cards' : end.asks ? 'notes' : thread.computerAsk && liveScreen === 'computer' ? 'screen' : null
  const [showsGoal, setShowsGoal] = useState(false)
  const capsule = (showCards: () => void) => <StatusCapsule gateway={gateway} contact={contact} thread={thread} showsGoal={showsGoal} toggleGoal={() => setShowsGoal(!showsGoal)} showCards={showCards} />
  // Older messages coming in at the top aren't news.
  const received = useMemo(() => receivedCount(recent), [recent])
  const askedBefore = useAsked(items)
  const replies = useMemo(() => replyCount(recent), [recent])

  // MARK: What the rows share

  const actions = useChatActions(gateway, contact, thread)
  const place = useMemo<Place>(() => ({ gateway, contact, thread, room: null, actions, finder, marks }), [gateway, contact, thread, actions, finder, marks])
  const files = useFiles(place, thread.sessionId ?? contact.chatId ?? null)
  const { turnsEnded } = thread
  const widgets = useMemo<WidgetChat>(() => ({ send: (words) => thread.sendFromWidget(words), turnsEnded, succession: widgetSuccession(items) }), [thread, turnsEnded, items])
  const { waitingAsks } = thread
  const asksKey = [...waitingAsks].join('\n')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const asks = useMemo(() => waitingAsks, [asksKey])
  const special = useCallback((row: Extract<ChatRow, { kind: 'cards' | 'failure' }>) => (row.kind === 'cards' ? <Cards /> : <Failure failure={row.failure} />), [])

  const header =
    rows.length > 0 ? (
      thread.hasEarlier ? <Earlier name={name} failed={thread.earlierFailed} retry={loadEarlier} /> : thread.banner && <Quiet>{thread.banner}</Quiet>
    ) : thread.phase === 'failed' ? (
      <LoadFailed words={thread.failure ?? `${name}’s chat didn’t load.`} retry={() => void thread.open()} />
    ) : thread.phase === 'loading' ? (
      <Loading name={name} since={thread.loadingSince} />
    ) : (
      isOpen && !isRunning && <EmptyChat contact={contact} send={(words) => thread.send(words)} />
    )

  return (
    <PlaceContext.Provider value={place}>
      <Files.Provider value={files}>
        <Widgets.Provider value={widgets}>
          <Bots.Provider value={gateway.contacts}>
            <WaitingAsks.Provider value={asks}>
              <TheBot.Provider value={contact}>
                <AskedContext.Provider value={askedBefore}>
                  <Frame chat={id} asksAt={asksAt} load={load} lineLoads={thread.lineLoads} asked={asked} rows={rows} renderRow={(row) => <Row row={row} special={special} />} received={received} replies={replies} isRunning={isRunning} target={target} onJumped={onJumped} marks={marks} header={header} onStart={thread.hasEarlier && !thread.earlierFailed ? loadEarlier : undefined} top={<FindBars gateway={gateway} contact={contact} finder={finder} />} floating={statusPlace === 'capsule' ? capsule : undefined} bottom={(sent) => <ChatBox onSent={sent} showsGoal={showsGoal} />} />
                </AskedContext.Provider>
              </TheBot.Provider>
            </WaitingAsks.Provider>
          </Bots.Provider>
        </Widgets.Provider>
      </Files.Provider>
    </PlaceContext.Provider>
  )
}

/** Where a chat's files come from: its Bot's own on the gateway, or pictures you sent from here. */
function useFiles({ gateway, contact, thread, finder }: Place, sessionId: string | null): FileSource {
  const isOnline = gateway.linkState.isOnline
  const profile = profileOf(contact)
  const { name } = contact
  return useMemo(() => {
    const source: FileSource = {
      gatewayId: gateway.id,
      isDemo: gateway.isDemo,
      isOnline,
      profile,
      sessionId,
      sentImages: thread?.sentImages,
      openPicture: (path, profile) => showChatPictures({ source, items: finder.items(), name, path, profile, go: (at) => finder.go(at) }),
      openPile: (paths, profile) => showPile({ source, items: finder.items(), name, paths, profile, go: (at) => finder.go(at) })
    }
    return source
  }, [gateway, isOnline, profile, name, sessionId, thread, finder])
}
