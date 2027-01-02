/**
 * The scrolling conversation with a Bot: bubbles for you and the Bot, exchanges with other Bots folded
 * into one line, and the cards waiting on you where they came in.
 */
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { usePassed } from '@/components/usePassed'
import { CardsBelow } from '@/features/artifacts/ArtifactCard'
import { RunLines, useRunLines } from '@/features/artifacts/RunLines'
import { composerState, useComposerState } from '@/features/composer/composerState'
import { selectedRange } from '@/features/composer/selectionReply'
import { quoted, quoteOfMessage, quoteOfSelection } from '@/features/composer/quotes'
import { useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { allExchanges } from '@/model/chat/botTalk'
import type { ChatThread } from '@/model/chat/ChatThread'
import { newLineItem } from '@/model/chat/readState'
import { isWorthALine } from '@/model/chat/replyTime'
import type { FindEarlier } from '@/model/chat/threadEarlier'
import type { WindowRows } from '@/model/chat/transcriptWindow'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { cn } from '@/lib/utils'
import { EndNotes } from '@/features/thread/EndNotes'
import { apart, messageRuns } from '@/features/thread/messageRuns'
import { QueuedBubbles } from '@/features/thread/QueuedBubbles'
import { useChatEnd } from '@/features/thread/useChatEnd'
import { StatusRow } from '@/features/status/ChatStatus'
import { LiveScreenCard } from '@/features/screen/LiveScreenCard'
import { useLiveScreen } from '@/features/screen/useLiveScreen'
import { useApp } from '@/model/react'
import { mediaHub } from '@/model/screen/mediaHub'
import { type ShownFile, widgetIn } from '@/model/pane/tabs'
import { useLabs } from '@/model/settings/labs'
import { appearedAnnouncement, type WaitingCards } from '@/features/thread/announcements'
import { ApprovalCard } from '@/features/thread/cards/ApprovalCard'
import { LostTurnCard } from '@/features/thread/cards/LostTurnCard'
import { TurnFailureCard } from '@/features/thread/cards/TurnFailureCard'
import { ReplyTimeLine } from '@/features/thread/ChatCardLines'
import { ConnectCard } from '@/features/thread/cards/ConnectCard'
import { QuestionCard } from '@/features/thread/cards/QuestionCard'
import { SecretCard, VaultCard } from '@/features/thread/cards/SecretCards'
import { ChatContactContext, NoticeLine } from '@/features/thread/FoldedLines'
import { EmptyChatStart } from '@/features/thread/EmptyChatStart'
import { WidgetContext, type WidgetChat } from '@/features/thread/InlineWidget'
import { BotExchangeLine, ItemView } from '@/features/thread/ItemView'
import { MediaContext, type MediaSource } from '@/features/thread/mediaSource'
import { usePictureViewer } from '@/features/pictures/PictureViewer'
import { type MessageActions, MessageActionsContext } from '@/features/thread/messageActions'
import { BotDirectoryContext, type BotDirectory } from '@/features/thread/ReportLines'
import { OutboxBubbles } from '@/features/thread/OutboxBubbles'
import { DateLabel, type EarlierMessages, Transcript } from '@/features/thread/Transcript'
import { useAsked } from '@/features/thread/replyShading'
import { AskedContext } from '@/features/thread/shadeMarks'
import { WaitingAsksContext } from '@/features/thread/transcriptContext'
import { useFinderJump, useFinding } from '@/features/thread/chatFinder'
import { messagePins } from '@/features/thread/messagePins'
import { receivedCount } from '@/features/thread/NewMessagesPill'
import { copyChatLink, useLinkedMessage } from '@/features/shell/chatLinks'
import { useShell } from '@/features/shell/ShellContext'
import { SideChatStart } from '@/features/sideChats/SideChatStart'
import { startSideChat } from '@/features/sideChats/startSideChat'
import { isOwnWindow } from '@/lib/ownWindow'
import { isSideChatId } from '@/model/sideChats/sideChat'
import { useExportShortcut } from '@/features/thread/ExportChatSheet'
import { cardsByRow, cardsIndex, isHidden, liveCards, type Row, shownItem, spokenTexts, startedByWork, startsRow, transcriptRows, unansweredFailures, widgetSuccession } from '@/features/thread/transcriptRows'

export function Conversation({ gateway, contact, thread, openFile }: { gateway: GatewayModel; contact: Contact; thread: ChatThread; openFile: (file: ShownFile) => void }) {
  const route = useShellRoute()
  const navigation = useShellNavigation()
  const shell = useShell()
  useExportShortcut(shell, gateway, contact, thread)
  const composer = useComposerState(gateway.id, contact.id)
  const side = gateway.sideChats.get(contact.id)
  /** The Bot itself, for what's the same in a side chat: its picture, screen and settings. */
  const bot = gateway.contact(gateway.sideChats.ownerOf(contact.id)) ?? contact
  const agentName = contact.name
  const items = thread.state.all
  const running = thread.state.isRunning

  // MARK: Jumps: a search hit in the address, or the message the chat was marked unread from.

  const [returnJump, setReturnJump] = useState<number | null>(null)
  const routeJump = side || route.messageId === null || Number.isNaN(Number(route.messageId)) ? null : Number(route.messageId)
  // Find, your messages, a quote or a pin (`ChatFinder`).
  const reach = useCallback<FindEarlier>((find, options) => thread.findEarlier(find, options), [thread])
  const finder = useFinding(contact.id, items, () => thread.hasFullHistory && !thread.hasEarlier, reach)
  const finderJump = useFinderJump(finder)
  const linkJump = useLinkedMessage(gateway.id, contact.id, items, { complete: thread.phase === 'ready' && (thread.hasFullHistory || thread.isAttached), reach, missing: (text) => finder?.say(text) })
  const target = routeJump ?? linkJump.target ?? finderJump ?? returnJump
  const [jumpedTo, setJumpedTo] = useState<number | null>(null)
  useEffect(() => {
    if (target !== null) setJumpedTo(target)
  }, [target])

  // Opening the chat reads it, unless a search is taking you somewhere already. Once per visit:
  // a second call would take the NEW line away.
  const openedOnce = useRef(false)
  useEffect(() => {
    if (openedOnce.current) return
    openedOnce.current = true
    const id = thread.opened()
    if (id !== null && routeJump === null) setReturnJump(Number(id))
    // Once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread])

  // Whether the chat goes back further than what it opened with, asked once for each copy of it.
  const { phase, isAttached, transcriptLoad: load } = thread
  useEffect(() => void thread.checkEarlier(), [thread, load, phase, isAttached])

  // MARK: The cards waiting on you, kept after the items there were when they appeared.

  const waiting: WaitingCards = { approvals: thread.approvals.length, questions: thread.questions.length, secrets: thread.secrets.length, vault: thread.vaultPrompts.length, connections: thread.connection ? 1 : 0 }
  const hasCards = waiting.approvals + waiting.questions + waiting.secrets + waiting.vault + waiting.connections > 0
  const lastId = items.length === 0 ? -1 : items[items.length - 1].id
  // A message you send while one waits, and the answer, come after it like any other message. Set while drawing:
  // an effect put the cards in the wrong place first, and moving them back lost a press on one.
  const cardsKey = `${hasCards}|${load}`
  const [placed, setPlaced] = useState({ key: cardsKey, after: lastId })
  if (placed.key !== cardsKey) setPlaced({ key: cardsKey, after: lastId })
  const cardsAt = cardsIndex(items, hasCards ? placed.after : null)

  // A card may be out of sight, or the screen reader elsewhere in the chat.
  const waitingKey = Object.values(waiting).join(',')
  const waitingBefore = useRef(waiting)
  useEffect(() => {
    const text = appearedAnnouncement(waitingBefore.current, waiting, agentName)
    if (text) announce(text)
    waitingBefore.current = waiting
    // Keyed by the counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitingKey, agentName])

  // MARK: What the running turn is doing.

  /** The turn running now is one for another Bot: what it does shows inside its folded line. */
  const runsForABot = running && thread.turnIsForABot

  // MARK: What the rows share.

  const exchanges = useMemo(() => allExchanges(items), [items])
  const keptFailures = useMemo(() => unansweredFailures(items, running), [items, running])
  const datedItems = useMemo(() => items.filter((item) => !isHidden(item, keptFailures)), [items, keptFailures])
  /** What makes a row, for how much of the chat is built: a folded exchange is one, and hidden tool lines none. */
  const counts = useMemo<WindowRows>(() => ({ exchanges, shown: startsRow(items, exchanges, keptFailures) }), [exchanges, items, keptFailures])
  const { madeArtifacts, live, turnStartIndex } = thread.state
  const making = liveCards(madeArtifacts, usePassed(live.artifacts.writingSince, 1500))
  const turnStart = items.length - thread.state.items.length + turnStartIndex
  const artifactCards = useMemo(() => cardsByRow(items, exchanges, keptFailures, making, turnStart), [items, exchanges, keptFailures, making, turnStart])
  // A side chat is a copy of the main one, which has the routines' news.
  const updates = useRunLines(gateway, side ? null : bot, items, counts)
  const readable = thread.readableItems()
  const newLineValue = thread.newLine ? newLineItem(thread.newLine, readable) : null
  const newLine = newLineValue === null ? null : Number(newLineValue)
  const { statusPlace, clearBox, replyBubbles } = useLabs()
  const { replyTimes } = thread.state
  const runs = useMemo(
    () => messageRuns(items, { kept: keptFailures, exchanges, inBubbles: replyBubbles, newLine, cardsAt, hasLineUnder: ({ id }, index) => updates.has(index) || (replyTimes[id] !== undefined && isWorthALine(replyTimes[id])) }),
    [items, keptFailures, exchanges, replyBubbles, newLine, cardsAt, updates, replyTimes]
  )

  const actions = useChatActions(gateway, contact, thread)
  const pictures = usePictureViewer(items, agentName, contact.id)
  const media = useMediaContext(gateway, contact, thread, openFile, pictures)
  const turnsEnded = thread.turnsEnded
  // A side chat is in a tab itself, and one of its own would write to the main chat.
  const isSide = side !== null
  const openInTab = useMemo(() => (isSide ? undefined : (file: string, profile: string | null) => navigation.openTab(widgetIn(contact, profile, file))), [isSide, navigation, contact])
  const widgets = useMemo<WidgetChat>(() => ({ send: (prompt) => thread.sendFromWidget(prompt), turnsEnded, succession: widgetSuccession(items), openInTab }), [thread, turnsEnded, items, openInTab])
  const directory = useMemo<BotDirectory>(() => ({ contacts: gateway.contacts.filter((bot) => bot.kind === 'agent'), open: (id) => navigation.openContact(id) }), [gateway.contacts, navigation])
  const asks = thread.waitingAsks
  const asksKey = [...asks].join('\n')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const waitingAsks = useMemo(() => asks, [asksKey])
  const asked = useAsked(items)

  const cards = (
    <>
      {/* Not waiting on you, as the rest are: it holds up only what's queued. */}
      {thread.lostTurns.map((turn) => (
        <LostTurnCard key={turn.id} turn={turn} disabled={!thread.canSend && !thread.isDemo} onDiscard={() => void thread.discardLostTurn(turn)} />
      ))}
      {thread.vaultPrompts.map((prompt) => (
        <VaultCard
          key={prompt.id}
          prompt={prompt}
          agentName={agentName}
          isUnencrypted={thread.isLinkUnencrypted}
          onAnswer={(secret, identifier, allows) => thread.answerVault(prompt, secret, identifier, allows)}
          onSkip={() => thread.skipVault(prompt)}
        />
      ))}
      {thread.connection && <ConnectCard thread={thread} card={thread.connection} agentName={agentName} />}
      {thread.approvals.map((approval, index) => (
        <ApprovalCard
          key={approval.id}
          approval={approval}
          agentName={agentName}
          // The oldest takes the message box's keys, while you aren't rewriting a message.
          showsKeys={index === 0 && composer.editing === null}
          disabled={!thread.answersGo}
          onAnswer={(choice) => thread.answerApproval(approval, choice)}
        />
      ))}
      {thread.questions.map((prompt) => (
        <QuestionCard
          key={prompt.id}
          prompt={prompt}
          agentName={agentName}
          answersFromBox={thread.questionTheBoxAnswers?.id === prompt.id}
          onAnswer={(answers) => thread.answerQuestion(prompt, answers)}
          onSkip={() => thread.skipQuestion(prompt)}
        />
      ))}
      {thread.secrets.map((prompt) => (
        <SecretCard key={prompt.id} prompt={prompt} agentName={agentName} isUnencrypted={thread.isLinkUnencrypted} onAnswer={(value) => thread.answerSecret(prompt, value)} onSkip={() => thread.skipSecret(prompt)} />
      ))}
    </>
  )

  /** What you wrote offline, at the end of the chat (`OutboxBubbles`). */
  const outbox = thread.outbox
  const end = useChatEnd(contact.id, thread)
  const liveScreen = useLiveScreen(mediaHub(useApp()), gateway, bot, thread)
  const hasStatusRow = statusPlace === 'row' && (items.length > 0 || running)
  /** What follows the message you're rewriting shows faded: Send replaces it. */
  const editing = composer.editing
  const renderRow = (row: Row, dates: ReadonlyMap<number, string>): ReactNode => {
    switch (row.kind) {
      case 'live': {
        // The row at the end, or wherever Settings › Labs has it, says Working or Typing.
        const made = artifactCards.get(null)
        return made ? <CardsBelow cards={made} /> : null
      }
      case 'cards':
        // Marked, for the status capsule's Show.
        return hasCards ? <div className="contents" data-waiting-cards="">{cards}</div> : cards
      case 'status':
        return <StatusRow key={contact.id} gateway={gateway} contact={bot} thread={thread} />
      case 'screen':
        return (
          <div className="contents" data-waiting-cards={row.machine === 'computer' && thread.computerAsk ? '' : undefined}>
            <LiveScreenCard gateway={gateway} contact={bot} thread={thread} machine={row.machine} />
          </div>
        )
      case 'notes':
        return <EndNotes gateway={gateway} contact={bot} thread={thread} end={end} />
      case 'queue':
        return <QueuedBubbles thread={thread} />
      case 'outbox':
        return <OutboxBubbles thread={thread} messages={outbox} />
      case 'exchange': {
        const exchange = row.exchange
        const first = items[exchange.start]
        const date = first ? dates.get(first.id) : undefined
        const inside = (id: number | null) => id !== null && items.slice(exchange.start, exchange.end).some((item) => item.id === id)
        return (
          <>
            {date && <DateLabel text={date} />}
            <BotExchangeLine exchange={exchange} items={items} agentName={agentName} scope={contact.id} running={runsForABot && exchange.end === items.length} reveals={inside(jumpedTo)} />
            {first && artifactCards.has(first.id) && <CardsBelow cards={artifactCards.get(first.id)!} date={first.date} />}
            <RunLines lines={updates.get(exchange.start)} />
          </>
        )
      }
      case 'item': {
        const item = items[row.index]
        const date = dates.get(item.id)
        const shown = shownItem(items, row.index)
        const joined = runs.get(item.id) ?? apart
        const isLast = row.index === items.length - 1
        const failure = thread.state.failure
        const time = thread.state.replyTimes[item.id]
        return (
          <>
            {date && <DateLabel text={date} />}
            {failure?.noticeId === item.id ? (
              // The last turn's failure, with what to do about it, where its notice would be.
              <TurnFailureCard thread={thread} failure={failure} contact={bot} />
            ) : (
              <div className={cn('transition-opacity duration-150', editing !== null && item.id > editing && 'opacity-40')}>
                <ItemView item={shown} scope={contact.id} agentName={agentName} joinsAbove={joined.above} joinsBelow={joined.below} spokenTexts={spokenTexts(shown, items, row.index)} writing={running && isLast} cards={artifactCards.get(item.id)} />
                {time && isWorthALine(time) && (
                  // As far under the message's bar as the bar is under its words.
                  <div className="wide:mt-2">
                    <ReplyTimeLine time={time} afterWork={startedByWork(items, row.index)} />
                  </div>
                )}
              </div>
            )}
            <RunLines lines={updates.get(row.index)} />
          </>
        )
      }
    }
  }

  // Older messages coming in at the top are neither new nor sent.
  const recent = thread.state.items
  const arrival = [recent.length, running ? 1 : 0, waitingKey, outbox.length, thread.lostTurns.length, liveScreen, end.key].join('|')
  const said = useMemo(() => recent.filter((item) => item.content.kind === 'user').length, [recent])
  // One you queue is at the chat's end too, and counts the same once it goes.
  const sent = said + (clearBox ? thread.queue.length : 0)
  const received = useMemo(() => receivedCount(recent), [recent])
  const earlier: EarlierMessages | undefined = thread.hasEarlier ? { failed: thread.earlierFailed, load: () => thread.loadEarlier() } : undefined

  const header = (
    <>
      {thread.banner && <NoticeLine text={thread.banner} />}
      {side ? <SideChatStart name={agentName} /> : items.length === 0 && !running && <EmptyChatStart contact={contact} send={(text) => thread.send(text)} />}
    </>
  )

  return (
    <MessageActionsContext.Provider value={actions}>
      <MediaContext.Provider value={media}>
        <WidgetContext.Provider value={widgets}>
          <ChatContactContext.Provider value={bot}>
            <BotDirectoryContext.Provider value={directory}>
              <WaitingAsksContext.Provider value={waitingAsks}>
                <AskedContext.Provider value={asked}>
                  <Transcript
                    items={items}
                    load={load}
                    lineLoads={thread.lineLoads}
                    rows={(start, until) => [
                      ...transcriptRows(items, cardsAt, start, exchanges, keptFailures, until),
                      ...(liveScreen && until === null ? [{ kind: 'screen', id: -5, machine: liveScreen } as const] : []),
                      ...(outbox.length > 0 && until === null ? [{ kind: 'outbox', id: -3 } as const] : []),
                      ...(end.hasNotes && until === null ? [{ kind: 'notes', id: -6 } as const] : []),
                      ...(hasStatusRow && until === null ? [{ kind: 'status', id: -4 } as const] : []),
                      ...(end.hasQueue && until === null ? [{ kind: 'queue', id: -7 } as const] : [])
                    ]}
                    counts={counts}
                    renderRow={renderRow}
                    datedItems={datedItems}
                    newLine={newLine}
                    target={target}
                    onJumped={() => {
                      if (routeJump !== null) navigation.clearMessageJump()
                      else if (linkJump.target !== null) linkJump.taken()
                      else if (finderJump !== null) finder?.jumpTaken()
                      else setReturnJump(null)
                    }}
                    arrival={arrival}
                    sent={sent}
                    received={received}
                    earlier={earlier}
                    header={header}
                    hasCapsule={statusPlace === 'capsule'}
                    waits={clearBox && (hasCards || end.asks || (liveScreen === 'computer' && thread.computerAsk !== null))}
                    label={side ? `Side chat with ${agentName}` : `Conversation with ${agentName}`}
                  />
                </AskedContext.Provider>
                {pictures.viewer}
              </WaitingAsksContext.Provider>
            </BotDirectoryContext.Provider>
          </ChatContactContext.Provider>
        </WidgetContext.Provider>
      </MediaContext.Provider>
    </MessageActionsContext.Provider>
  )
}

/**
 * What you can do to a chat's messages. Reply and selected words go into the box as quotes; Edit,
 * Try Again and Undo go through the box's state, which asks first when they remove more than the
 * last exchange. Made again only when what they decide on changes, so the rows aren't all built
 * again with each word of a reply; the menu itself is worked out as it opens.
 */
function useChatActions(gateway: GatewayModel, contact: Contact, thread: ChatThread): MessageActions {
  const name = contact.name
  const isSide = isSideChatId(contact.id)
  // The phone's layout has no side pane to open one in.
  const { isPhone } = useShell()
  const takesAside = !isSide && (!isPhone || isOwnWindow())
  const decides = [thread.lastSent?.id, thread.retryReply?.id, thread.rewindUnavailable, thread.tryAgainUnavailable, thread.isAttached, thread.phase].join('|')
  return useMemo<MessageActions>(() => {
    const composer = () => composerState(gateway.id, contact.id)
    return {
      agentName: name,
      canReact: (item) => thread.canReact(item),
      react: (emoji, item) => thread.react(emoji, item),
      reply: (item) => {
        const quote = quoted(item, name)
        if (quote) composer().reply(gateway.drafts, quoteOfMessage(quote.author, quote.text))
      },
      quote: (item, words) => {
        const author = quoted(item, name)?.author ?? name
        composer().replyToWords({ quote: quoteOfSelection(author, words), range: selectedRange() })
      },
      // Hermes can't go back to one it has summed up.
      canEdit: (item) => item.content.kind === 'user' && item.id >= 0,
      canRetry: (item) => item.id === thread.retryReply?.id,
      canRewind: (item) => item.id === thread.lastSent?.id,
      rewindUnavailable: (item) => (item.id === thread.retryReply?.id ? thread.tryAgainUnavailable : thread.rewindUnavailable),
      edit: (item) => composer().startEditing(gateway.drafts, item),
      retry: () => composer().tryAgain(thread),
      undo: () => composer().undo(thread),
      takeAside: takesAside
        ? (item) => {
            const quote = quoted(item, name)
            startSideChat(gateway, contact, quote ? quoteOfMessage(quote.author, quote.text) : undefined)
          }
        : null,
      // A side chat isn't in the list of chats, and has no address to link to.
      markUnread: isSide ? null : (item) => gateway.markUnread(contact, thread.readableItem(item.id)),
      pins: isSide ? null : messagePins(gateway, contact.id, (item) => (item.content.kind === 'user' ? 'You' : name)),
      copyLink: isSide ? null : (item) => copyChatLink(gateway, contact.id, item)
    }
    // `decides` stands for what the menu's choices read from the chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gateway, contact, thread, name, decides, isSide, takesAside])
}

/** Where a chat's media comes from: the Bot's files on the gateway, or images you sent from this app. */
function useMediaContext(gateway: GatewayModel, contact: Contact, thread: ChatThread, openFile: (file: ShownFile) => void, { open: openPicture, openPile }: Pick<ReturnType<typeof usePictureViewer>, 'open' | 'openPile'>): MediaSource {
  const opener = useRef(openFile)
  useEffect(() => {
    opener.current = openFile
  }, [openFile])
  const profile = profileOf(contact)
  const sessionId = thread.sessionId ?? contact.chatId ?? null
  const isOnline = gateway.linkState.isOnline
  return useMemo<MediaSource>(
    () => ({ gatewayId: gateway.id, profile, sessionId, isDemo: gateway.isDemo, sentImages: thread.sentImages, openFile: (file) => opener.current(file), openPicture, openPile, isOnline }),
    [gateway.id, gateway.isDemo, profile, sessionId, thread.sentImages, openPicture, openPile, isOnline]
  )
}
