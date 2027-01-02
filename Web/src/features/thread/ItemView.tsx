/** A transcript item as a conversation shows it. */
import { ChevronRight, Clock, GitBranch, MessageSquare, MessagesSquare, Phone } from 'lucide-react'
import { memo, type ReactNode, useContext, useMemo, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { ArtifactCards, CardsBelow, NamedCards } from '@/features/artifacts/ArtifactCard'
import { messageParts } from '@/features/composer/quotes'
import { memberColorClass, memberColorStyle, type MemberColor } from '@/features/rooms/memberColor'
import { fileKind } from '@/features/files/fileKind'
import { refName, splitAttachments, type AttachmentRef } from '@/model/chat/attachment'
import { callClock, spokenClock } from '@/model/voice/callClock'
import { type BotExchange, exchangeSummary } from '@/model/chat/botTalk'
import { fromRoutine } from '@/model/chat/gatewayTurn'
import { shownFileName } from '@/model/chat/pastedText'
import { isVoiceNote, splitVoiceNote } from '@/model/chat/voiceNote'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { type Contact, profileOf } from '@/model/contact'
import { detected } from '@/model/chat/detectedText'
import { useLabs } from '@/model/settings/labs'
import { cn } from '@/lib/utils'
import { PluginCardLine } from '@/features/thread/ChatCardLines'
import { useShell } from '@/features/shell/ShellContext'
import { Caption, CommandOutput, FoldedRow, NoticeLine, ReportPeek, WorkingRow } from '@/features/thread/FoldedLines'
import { MediaView } from '@/features/thread/Media'
import { Notice } from '@/features/thread/Notice'
import { useChatPicture } from '@/features/thread/chatPicture'
import { fileName, MediaContext, openMedia, useMediaSource } from '@/features/thread/mediaSource'
import { useChatFinder } from '@/features/thread/chatFinder'
import { isOnlyCards } from '@/features/thread/markdownBlocks'
import { isOnlyPictures, MessageBody, PlainText } from '@/features/thread/MessageText'
import { MessageRow } from '@/features/thread/MessageRow'
import { BotAnswerLine, BotAskLine, BotMessageLine, PagePromptLine, ResultLine } from '@/features/thread/ReportLines'
import { InBubbles } from '@/features/thread/replyBubbles'
import { XPostCards } from '@/features/thread/XPostCard'
import { AskedContext } from '@/features/thread/shadeMarks'
import { isToolActivity, type ShownCard } from '@/features/thread/transcriptRows'
import { WaitingAsksContext } from '@/features/thread/transcriptContext'

/** Rooms only: who wrote a member's reply. */
export interface MemberAuthor {
  name: string
  contact: Contact | null
  /** The member's handle: a quote of its words mentions it, so the reply goes to that member. */
  handle?: string | null
  /** Its avatar's colour, which its name shows in. */
  color?: MemberColor | null
}

export interface ItemViewProps {
  item: TranscriptItem
  /** The chat or room, for which message Read Aloud reads. */
  scope: string
  agentName: string
  joinsAbove?: boolean
  joinsBelow?: boolean
  /** Transcripts for a reply's voice memos, by path. */
  spokenTexts?: Record<string, string>
  /** The message still being written: its dates, addresses and the like aren't looked for until it's done. */
  writing?: boolean
  author?: MemberAuthor | null
  /** Rooms only: the files that came with the message. */
  files?: ReactNode
  /** The artifacts its turn made, for their cards under it (`cardsByRow`). */
  cards?: readonly ShownCard[]
}

/**
 * A Bot's message: in bubbles as wide as its text, or, with those off in Labs, its words on the pane, the column's width.
 * Bubbles in a row share a corner where they meet (`messageRuns`); on a wide page each message's bar is beside it.
 * `bare`: only pictures that came together, which need none.
 */
export function AgentBubble({ joinsAbove = false, joinsBelow = false, found = false, bare = false, children }: { joinsAbove?: boolean; joinsBelow?: boolean; found?: boolean; bare?: boolean; children: ReactNode }) {
  const { replyBubbles } = useLabs()
  const inBubbles = replyBubbles && !bare
  return (
    <InBubbles.Provider value={inBubbles}>
      <div
        // What a jump to this message outlines (`.found-row` in thread.css).
        data-found-bubble={found || undefined}
        data-joins-above={joinsAbove || undefined}
        data-joins-below={joinsBelow || undefined}
        className={cn('min-w-0 text-ink', inBubbles ? 'bot-side self-start max-w-[min(var(--bubble-max),100%)] rounded-bubble' : 'w-full rounded-lg')}
      >
        {children}
      </div>
    </InBubbles.Provider>
  )
}

/** An item of the conversation. In bubbles, one that joins the message above is 4 px under it, not the rows' 16. With them off, a turn on a wide page starts further down: the rows' own spacing, and as much again unless it joins the reply above. */
export const ItemView = memo(function ItemView(props: ItemViewProps) {
  const { isPhone } = useShell()
  const { replyBubbles } = useLabs()
  return (
    <div className={cn('flex w-full min-w-0 flex-col', replyBubbles ? props.joinsAbove && '-mt-[12px]' : props.joinsAbove ? 'phone:-mt-2' : !isPhone && 'pt-3')}>
      <ItemContent {...props} />
      {props.cards && props.item.content.kind !== 'assistant' && <CardsBelow cards={props.cards} date={props.item.date} />}
    </div>
  )
})

function ItemContent({ item, scope, agentName, joinsAbove = false, joinsBelow = false, spokenTexts, writing = false, author = null, files, cards }: ItemViewProps) {
  const content = item.content
  const readingKey = `${scope}:${item.id}`
  switch (content.kind) {
    case 'user':
      return (
        <MessageRow item={item} text={messageParts(splitAttachments(content.text).text).flatMap((part) => (part.kind === 'text' ? [part.text] : [])).join('\n\n')} author="You" isMine readingKey={readingKey} files={files}>
          <UserBubbleContent text={content.text} itemId={item.id} detects={!writing} said={item.date} joinsAbove={joinsAbove} joinsBelow={joinsBelow} />
        </MessageRow>
      )
    case 'assistant':
      return (
        <div className="w-full">
          <MessageRow item={item} text={content.text} author={agentName} isMine={false} readsAloud readingKey={readingKey} hasBubble={!isOnlyPictures(content.text)}>
            {/* Each at its own width, and never wider than the row. */}
            <div className="flex w-full min-w-0 flex-col items-start gap-2">
              {!isOnlyCards(content.text) && (
                <AgentBubble joinsAbove={joinsAbove} joinsBelow={joinsBelow} bare={isOnlyPictures(content.text)} found>
                  <MessageBody text={content.text} place={{ item: item.id, author: null }} spokenTexts={spokenTexts} detects={!writing} said={item.date} />
                </AgentBubble>
              )}
              <XPostCards text={content.text} />
              <NamedCards text={content.text} date={item.date} />
              {cards && <ArtifactCards cards={cards} date={item.date} />}
            </div>
          </MessageRow>
        </div>
      )
    case 'member': {
      const name = author?.name ?? content.id
      return (
        <MessageRow item={item} text={content.text} author={name} mention={author?.handle ?? null} isMine={false} readsAloud readingKey={readingKey} bubbleInset={author?.contact ? 38 : 0} hasBubble={!isOnlyPictures(content.text)} files={files}>
          <div className="flex w-full min-w-0 items-start gap-2.5">
            {author?.contact && <AgentAvatar contact={author.contact} size={28} showsStatus={false} />}
            <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
              <span className={cn('text-[13px] font-medium select-none', author?.color ? memberColorClass : 'text-secondary-ink')} style={author?.color ? memberColorStyle(author.color) : undefined}>
                {name}
              </span>
              <MemberMedia profile={author?.contact ? profileOf(author.contact) : null}>
                {!isOnlyCards(content.text) && (
                  <AgentBubble bare={isOnlyPictures(content.text)} found>
                    <MessageBody text={content.text} place={{ item: item.id, author: content.id }} detects={!writing} said={item.date} />
                  </AgentBubble>
                )}
                <XPostCards text={content.text} />
                <NamedCards text={content.text} date={item.date} author={content.id} />
              </MemberMedia>
            </div>
          </div>
        </MessageRow>
      )
    }
    case 'notice':
      return <Notice content={content} />
    case 'viewNotice':
      return <NoticeLine text={content.simple} />
    case 'voiceCall':
      return <VoiceCallLine seconds={content.seconds} />
    case 'result':
      return <ResultLine title={content.title} detail={content.detail} />
    case 'routine':
      return <RoutineLine name={content.name} output={content.output} />
    case 'botMessage':
      return <BotMessageLine from={content.from} text={content.text} />
    case 'pagePrompt':
      return <PagePromptLine name={content.name} text={content.text} />
    case 'botAsk':
      return <BotAskRow item={item} />
    case 'botAnswer':
      return <BotAnswerLine answers={content.answers} />
    case 'pluginCard':
      return <PluginCardLine plugin={content.plugin} text={content.text} />
    case 'output':
      return (
        <MessageRow item={item} text={content.text} author={agentName} isMine={false} readingKey={readingKey} hasBubble={false}>
          <CommandOutput text={content.text} />
        </MessageRow>
      )
    case 'background':
      return (
        <MessageRow item={item} text={content.result} author={agentName} isMine={false} readsAloud readingKey={readingKey}>
          <div data-found-bubble="" className="flex w-full min-w-0 flex-col gap-1.5 rounded-lg">
            <span className="flex items-center gap-1.5 text-[13px] font-medium text-secondary-ink">
              <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="line-clamp-2">Background task: {content.task}</span>
            </span>
            <AgentBubble>
              <MessageBody text={content.result} place={{ item: item.id, author: null }} />
            </AgentBubble>
            <NamedCards text={content.result} date={item.date} />
          </div>
        </MessageRow>
      )
    default:
      // What a Bot did on the way to a reply (`isToolActivity`), and an artifact, whose card is with the message before it.
      return null
  }
}

/** A call that came up in this chat, and how long it was, as a date between messages is shown. Only this app keeps it. */
function VoiceCallLine({ seconds }: { seconds: number }) {
  return (
    <p role="note" aria-label={`Voice call, ${spokenClock(seconds)}`} className="flex w-full items-center justify-center gap-1.5 pt-3 text-[12px] select-none text-secondary-ink">
      <Phone className="size-3 fill-current" aria-hidden="true" />
      <span aria-hidden="true">Voice call · {callClock(seconds)}</span>
    </p>
  )
}

function BotAskRow({ item }: { item: TranscriptItem }) {
  const waiting = useContext(WaitingAsksContext)
  if (item.content.kind !== 'botAsk') return null
  return <BotAskLine ask={item.content.ask} waiting={waiting.has(item.content.ask.id)} />
}

/** Your message as wide as its text: attachments above the bubble, and inside it what it quotes, each quote with what you said to it. */
/** Your message as wide as its text: attachments above the bubble, and inside it what it quotes. `itemId`: the message it is, for a quote in it to come back to; absent while it's being sent. */
export function UserBubbleContent({ text, itemId = null, detects = false, said = null, joinsAbove = false, joinsBelow = false }: { text: string; itemId?: number | null; detects?: boolean; said?: number | null; joinsAbove?: boolean; joinsBelow?: boolean }) {
  const finder = useChatFinder()
  const { text: withQuote, attachments } = splitAttachments(text)
  // A voice note's transcript rides at the end of the text; it shows under the note instead.
  const spoken = attachments.some((ref) => isVoiceNote(ref.path)) ? splitVoiceNote(withQuote) : { text: withQuote, transcript: null }
  const parts = messageParts(spoken.text)
  // Audio and video you sent get a player; the rest show as tiles.
  const isPlayable = (ref: AttachmentRef) => ref.kind === 'file' && ['audio', 'video'].includes(fileKind(ref.path))
  const playable = attachments.filter(isPlayable)
  const tiles = attachments.filter((ref) => !isPlayable(ref))
  return (
    <div data-found-bubble={itemId !== null || undefined} className="flex max-w-(--bubble-max) min-w-0 flex-col items-end gap-1.5 rounded-[18px]">
      {playable.map((ref) => (
        <div key={ref.path} className="w-full max-w-[440px] rounded-[18px] bg-selection p-2.5">
          <MediaView path={ref.path} transcript={isVoiceNote(ref.path) ? (spoken.transcript ?? undefined) : undefined} voice={isVoiceNote(ref.path)} />
        </div>
      ))}
      {tiles.length > 0 && (
        <div className="flex flex-wrap justify-end gap-1.5">
          {tiles.map((ref) => (
            <AttachmentTile key={ref.path} attachment={ref} />
          ))}
        </div>
      )}
      {parts.length > 0 && (
        <div className={cn('message-text flex min-w-0 flex-col gap-1.5 rounded-[18px] bg-user-bubble px-3 py-[9px] text-user-bubble-ink select-text phone:px-3.5', joinsAbove && 'rounded-tr-[6px]', joinsBelow && 'rounded-br-[6px]')} style={{ overflowWrap: 'anywhere' }}>
          {parts.map((part, index) =>
            part.kind === 'quote' ? (
              // In a chat or room it shows the message it came from, with a way back.
              finder && itemId !== null ? (
                <button
                  key={index}
                  type="button"
                  title="Show the quoted message"
                  onClick={() => finder.followQuote(part.text, itemId)}
                  className={cn(
                    'line-clamp-2 border-l-2 border-user-bubble-ink/35 pl-2 text-left text-[13px] text-user-bubble-ink/70 outline-none hover:text-user-bubble-ink focus-visible:ring-[3px] focus-visible:ring-ring/50',
                    index > 0 && parts[index - 1].kind !== 'quote' && 'mt-1'
                  )}
                >
                  {part.text}
                </button>
              ) : (
                // A little more room above a quote that follows your words.
                <p key={index} className={cn('line-clamp-2 border-l-2 border-user-bubble-ink/35 pl-2 text-[13px] text-user-bubble-ink/70', index > 0 && parts[index - 1].kind !== 'quote' && 'mt-1')}>
                  {part.text}
                </p>
              )
            ) : (
              <PlainText key={index} text={part.text} items={detects ? detected(part.text, said) : undefined} />
            )
          )}
        </div>
      )}
    </div>
  )
}

/** A file you sent: an image as a thumbnail from this app's copy or the gateway's, anything else as its name. Either opens in the viewer. */
function AttachmentTile({ attachment }: { attachment: AttachmentRef }) {
  const source = useMediaSource()
  const isImage = attachment.kind === 'image' || fileKind(attachment.path) === 'image'
  const { phase } = useChatPicture(isImage ? attachment.path : null)
  const name = refName(attachment) || fileName(attachment.path)
  // A long paste (`pastedText.ts`) by what it is rather than its generated name.
  const shown = shownFileName(name)
  return (
    <button
      type="button"
      title={`Open ${shown}`}
      onClick={() => openMedia(source, { name, path: attachment.path })}
      className="flex items-center gap-2 overflow-hidden rounded-[14px] border border-border bg-pane hover-fill text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {isImage && phase.kind === 'ready' ? (
        <img src={phase.url} alt={name} className="block max-h-40 hover:brightness-90 max-w-[220px] object-cover" />
      ) : (
        <span className="flex max-w-[220px] flex-col px-3 py-2">
          <span className="truncate text-[13px] font-medium text-ink">{shown}</span>
          <span className="text-[12px] text-secondary-ink">{isImage ? (phase.kind === 'failed' ? 'Image' : 'Getting the image…') : shown === name ? 'File' : 'Text'}</span>
        </span>
      )}
    </button>
  )
}

/**
 * A routine's output, posted in its Bot's chat: one line with the routine's name, which opens to what it said.
 * They come often, so they stay out of the way of what Bots say to you.
 */
function RoutineLine({ name, output }: { name: string; output: string }) {
  return (
    <FoldedRow icon={Clock} opens={output !== ''} label={fromRoutine(name)}>
      <div data-quote-author={fromRoutine(name)}>
        <ReportPeek text={output} style="markdown" />
      </div>
    </FoldedRow>
  )
}

/**
 * Another Bot's message and everything this Bot did for it, as one folded line. The reply went back
 * to that Bot, so none of it is a message to you: it stays folded until you open it.
 */
export function BotExchangeLine({ exchange, items, agentName, scope, running, reveals }: { exchange: BotExchange; items: readonly TranscriptItem[]; agentName: string; scope: string; running: boolean; reveals: boolean }) {
  const [chosen, setChosen] = useState<boolean | null>(null)
  const open = chosen ?? reveals
  const first = items[exchange.start]
  const rest = items.slice(exchange.start + 1, exchange.end).filter((item) => !isToolActivity(item))
  const Icon = exchange.isNote ? MessageSquare : MessagesSquare
  return (
    <div className="flex w-full min-w-0 flex-col gap-1">
      <button type="button" aria-expanded={open} onClick={() => setChosen(!open)} className="flex max-w-full items-center gap-1.5 rounded-md py-0.5 text-left text-[13px] text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
        {running ? (
          <WorkingRow words={{ text: exchangeSummary(exchange, true) }} />
        ) : (
          <>
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate">{exchangeSummary(exchange, false)}</span>
          </>
        )}
        <ChevronRight aria-hidden="true" className={cn('size-3 shrink-0 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <div className="ml-[7px] flex min-w-0 flex-col gap-2 border-l-[1.5px] border-secondary-ink/35 pl-3.5">
          {first?.content.kind === 'botMessage' && first.content.text !== '' && (
            <>
              <Caption text={`${exchange.from} wrote`} />
              <ReportPeek text={first.content.text} style="markdown" />
            </>
          )}
          {/* Not written to you, so what matters to you isn't marked. */}
          <AskedContext.Provider value={null}>
            {rest.map((item, index) => (
              <ItemView key={item.id} item={item} scope={scope} agentName={agentName} writing={running && index === rest.length - 1} />
            ))}
          </AskedContext.Provider>
        </div>
      )}
    </div>
  )
}

/** Files a room member names live in its own profile. */
function MemberMedia({ profile, children }: { profile: string | null; children: ReactNode }) {
  const source = useMediaSource()
  const value = useMemo(() => (source && profile ? { ...source, profile } : source), [source, profile])
  return <MediaContext.Provider value={value}>{children}</MediaContext.Provider>
}
